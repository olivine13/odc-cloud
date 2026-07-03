#!/usr/bin/env bash
# ODC 开发环境初始化 / 配置（容器内安装 CLI、复制 marketplace、写入 settings.json）
if [ -z "${BASH_VERSION:-}" ]; then
    echo "请使用 bash 运行: bash $0 ..." >&2
    exit 1
fi
set -eo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

WORKSPACE="${WORKSPACE:-/workspace/users}"
ODC_PORT_OFFSET="${ODC_PORT_OFFSET:-5000}"
ODC_MARKETPLACE_SOURCE="${ODC_MARKETPLACE_SOURCE:-/workspace/infra/odc/marketplace}"
CONTAINER_SETTINGS_PATH="/workspace/.odc/config/settings.json"
NVM_INSTALL_VERSION="${NVM_INSTALL_VERSION:-0.40.3}"
ODC_NODE_VERSION="${ODC_NODE_VERSION:-24.7.0}"

usage() {
    cat <<'EOF'
用法:
  manage-odc-env.sh status <用户名>
  manage-odc-env.sh show <用户名>
  manage-odc-env.sh odc-status <用户名>
  manage-odc-env.sh start-odc <用户名>
  manage-odc-env.sh stop-odc <用户名>
  manage-odc-env.sh init <用户名> [选项]
  manage-odc-env.sh apply <用户名> [选项]

选项:
  --agent <name>              默认 agent（claude|codebuddy|codex|cursor|gemini|kimi）
  --wecom-bot-id <id>         可选
  --wecom-secret <secret>     可选
  --wecom-owner-id <id>       可选
  --wecom-owner-name <name>   可选
  --odc-port <port>           默认 uid+5000
  --odc-display-name <name>   默认 <用户名>@odc-cloud

环境变量:
  ODC_MARKETPLACE_SOURCE      marketplace 源目录（默认 /workspace/infra/odc/marketplace）
  ODC_SETTINGS_TEMPLATE       settings.json 模板
  AGENT_INSTALLERS_JSON       agent 安装命令 JSON
  ODC_NODE_VERSION            容器内 Node 版本（默认 24.7.0）
EOF
}

require_root_or_sudo() {
    if [ "$(id -u)" -ne 0 ] && ! sudo -n true 2>/dev/null; then
        echo "错误：需要 root 权限或 sudo" >&2
        exit 1
    fi
}

run_root() {
    if [ "$(id -u)" -eq 0 ]; then
        "$@"
    else
        sudo "$@"
    fi
}

validate_username() {
    local username=$1
    if ! [[ "$username" =~ ^[a-z0-9_]{3,20}$ ]]; then
        echo "错误：用户名无效: ${username}" >&2
        exit 1
    fi
    if ! id "$username" >/dev/null 2>&1; then
        echo "错误：宿主机用户 $username 不存在" >&2
        exit 1
    fi
}

machine_from_user() {
    echo "dev-${1}"
}

settings_path_for() {
    printf '%s/%s/.odc/config/settings.json' "$WORKSPACE" "$1"
}

default_odc_port() {
    local username=$1
    echo $(( $(id -u "$username") + ODC_PORT_OFFSET ))
}

get_container_leader() {
    local machine=$1
    local leader
    leader=$(machinectl show "$machine" -p Leader --value 2>/dev/null || true)
    if [ -z "$leader" ] || [ "$leader" = "0" ]; then
        return 1
    fi
    echo "$leader"
}

# 与 manage-users.sh 中 get_machine_container_ip 保持一致
get_machine_container_ip() {
    local machine=$1
    local ip leader iface

    ip=$(machinectl show "$machine" -p Address --value 2>/dev/null | awk '{print $1}')
    if [ -n "$ip" ]; then
        echo "$ip"
        return 0
    fi

    leader=$(machinectl show "$machine" -p Leader --value 2>/dev/null)
    if [ -z "$leader" ] || [ "$leader" = "0" ]; then
        return 1
    fi

    for iface in host0 eth0 ens3; do
        ip=$(sudo nsenter -t "$leader" -n ip -4 -o addr show "$iface" 2>/dev/null \
            | awk '{print $4}' | cut -d/ -f1 | head -1)
        if [ -n "$ip" ]; then
            echo "$ip"
            return 0
        fi
    done

    ip=$(sudo nsenter -t "$leader" -n ip -4 -o addr show scope global 2>/dev/null \
        | awk '{print $4}' | cut -d/ -f1 | head -1)
    [ -n "$ip" ] && echo "$ip"
}

tcp_port_open() {
    local host=$1 port=$2
    timeout 1 bash -c "echo >/dev/tcp/${host}/${port}" 2>/dev/null
}

read_odc_port_from_settings() {
    local username=$1 default_port port_raw
    default_port=$(default_odc_port "$username")
    port_raw=$(run_in_container_user "$username" "python3 -c \"
import json
path='${CONTAINER_SETTINGS_PATH}'
default_port=${default_port}
try:
    with open(path, encoding='utf-8') as f:
        s = json.load(f)
    port = (s.get('server') or {}).get('port')
    print(port if isinstance(port, int) else default_port)
except (FileNotFoundError, OSError, json.JSONDecodeError, TypeError, ValueError):
    print(default_port)
\"" 2>/dev/null | tail -1) || port_raw=""
    if [[ "$port_raw" =~ ^[0-9]+$ ]]; then
        echo "$port_raw"
    else
        echo "$default_port"
    fi
}

run_in_container_user() {
    local username=$1
    local cmd=$2
    local machine leader

    machine=$(machine_from_user "$username")
    leader=$(get_container_leader "$machine") || {
        echo "错误：容器 $machine 未运行" >&2
        return 1
    }
    # 进入容器 mount+pid 命名空间，再以目标用户执行（避免 nsenter -S/-G/-w 兼容性问题）
    run_root nsenter -t "$leader" -m -p -- \
        runuser -u "$username" -- \
        /bin/bash -lc "cd /workspace && unset NVM_DIR && ${cmd}"
}

run_in_container_root() {
    local username=$1
    local cmd=$2
    local machine leader

    machine=$(machine_from_user "$username")
    leader=$(get_container_leader "$machine") || {
        echo "错误：容器 $machine 未运行" >&2
        return 1
    }
    run_root nsenter -t "$leader" -m -p -- \
        /bin/bash -lc "cd /workspace && ${cmd}"
}

# 容器内非交互 shell 加载 nvm（WebSSH 交互环境下 nvm 在 .bashrc，nsenter 不会执行到）
container_nvm_preamble() {
    cat <<'EOF'
export HOME="${HOME:-/workspace}"
export NVM_DIR="$HOME/.nvm"
if [ -s "$NVM_DIR/nvm.sh" ]; then
    # shellcheck source=/dev/null
    . "$NVM_DIR/nvm.sh"
fi
EOF
}

get_agent_install_cmd() {
    local agent=$1
    local json=${AGENT_INSTALLERS_JSON:-}
    local cmd
    if [ -z "$json" ] || [ ! -f "$json" ]; then
        echo "错误：未找到 AGENT_INSTALLERS_JSON: ${json:-（未设置）}" >&2
        return 1
    fi
    if ! command -v jq >/dev/null 2>&1; then
        echo "错误：宿主机需要 jq" >&2
        return 1
    fi
    cmd=$(jq -r --arg a "$agent" '.[$a] // empty' "$json")
    if [ -z "$cmd" ] || [ "$cmd" = "null" ]; then
        echo "错误：agent-installers.json 中未定义 agent: ${agent}" >&2
        return 1
    fi
    echo "$cmd"
}

sync_marketplace() {
    local username=$1
    local src=$ODC_MARKETPLACE_SOURCE
    local dest="${WORKSPACE}/${username}/projects/marketplace"

    if [ ! -d "$src" ]; then
        echo "错误：marketplace 源目录不存在: ${src}" >&2
        return 1
    fi
    if ! command -v rsync >/dev/null 2>&1; then
        echo "错误：宿主机未安装 rsync，请先安装 rsync" >&2
        return 1
    fi

    echo ">>> 复制 marketplace -> ${dest}"
    run_root mkdir -p "${WORKSPACE}/${username}/projects"
    run_root rsync -a --delete "${src}/" "${dest}/"
    run_root chown -R "${username}:odc-cloud" "${WORKSPACE}/${username}/projects"
    echo "marketplace 已同步"
}

ensure_container_base_packages() {
    local username=$1
    echo ">>> 检查容器基础依赖（curl/git/jq）"
    run_in_container_root "$username" '
        export DEBIAN_FRONTEND=noninteractive
        need=""
        for pkg in curl git jq ca-certificates; do
            dpkg -s "$pkg" >/dev/null 2>&1 || need="$need $pkg"
        done
        if [ -n "$need" ]; then
            apt-get update -qq
            apt-get install -y -qq $need
        fi
    '
}

install_nvm_and_node() {
    local username=$1
    echo ">>> 安装 nvm v${NVM_INSTALL_VERSION} + Node ${ODC_NODE_VERSION}"
    run_in_container_user "$username" "$(container_nvm_preamble)
        if [ ! -s \"\$NVM_DIR/nvm.sh\" ]; then
            curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v${NVM_INSTALL_VERSION}/install.sh | bash
        fi
        # shellcheck source=/dev/null
        . \"\$NVM_DIR/nvm.sh\"
        nvm install ${ODC_NODE_VERSION}
        nvm alias default ${ODC_NODE_VERSION}
        node -v && npm -v
    "
}

install_global_npm_packages() {
    local username=$1
    echo ">>> 安装全局 npm 包（odc / acpx / pm2）"
    run_in_container_user "$username" "$(container_nvm_preamble)
        npm install -g @omni/odc@latest --registry=https://knpm.tmeoa.com/
        npm install -g acpx@latest
        npm install -g pm2
        command -v odc && odc --version || true
    "
}

install_agent_cli() {
    local username=$1
    local agent=$2
    local install_cmd
    install_cmd=$(get_agent_install_cmd "$agent") || return 1
    echo ">>> 安装 agent CLI: ${agent}"
    run_in_container_user "$username" "$(container_nvm_preamble)
        ${install_cmd}
    "
}

write_settings_json() {
    local username=$1
    local settings_path template tmp
    local agent=$2 bot_id=$3 secret=$4 owner_id=$5 owner_name=$6
    local odc_port=$7 display_name=$8

    template=${ODC_SETTINGS_TEMPLATE:-}
    settings_path=$(settings_path_for "$username")
    if [ -z "$template" ] || [ ! -f "$template" ]; then
        echo "错误：settings 模板不存在: ${template:-（未设置）}" >&2
        return 1
    fi
    if ! command -v jq >/dev/null 2>&1; then
        echo "错误：宿主机需要 jq" >&2
        return 1
    fi

    run_root mkdir -p "$(dirname "$settings_path")"
    tmp=$(mktemp)
    jq \
        --argjson port "$odc_port" \
        --arg agent "$agent" \
        --arg botId "$bot_id" \
        --arg secret "$secret" \
        --arg ownerId "$owner_id" \
        --arg ownerName "$owner_name" \
        --arg marketplace "/workspace/projects/marketplace" \
        --arg displayName "$display_name" \
        '.server.port = $port
        | .defaultAgent = $agent
        | .wecom.botId = $botId
        | .wecom.secret = $secret
        | .wecom.ownerId = $ownerId
        | .wecom.ownerName = $ownerName
        | .marketplace.source = $marketplace
        | .odcDisplayName = $displayName' \
        "$template" >"$tmp"
    run_root cp "$tmp" "$settings_path"
    rm -f "$tmp"
    run_root chown "${username}:odc-cloud" "$settings_path"
    run_root chmod 644 "$settings_path"
    echo "已写入 ${settings_path}"
}

update_settings_json() {
    local username=$1
    local settings_path=$2
    local bot_id=$3 secret=$4 owner_id=$5 owner_name=$6
    local odc_port=$7 display_name=$8
    local tmp

    if [ ! -f "$settings_path" ]; then
        echo "错误：未找到 ODC 配置文件 ${settings_path}，请先执行初始化" >&2
        return 1
    fi
    if ! command -v jq >/dev/null 2>&1; then
        echo "错误：宿主机需要 jq" >&2
        return 1
    fi

    tmp=$(mktemp)
    jq \
        --argjson port "$odc_port" \
        --arg botId "$bot_id" \
        --arg secret "$secret" \
        --arg ownerId "$owner_id" \
        --arg ownerName "$owner_name" \
        --arg marketplace "/workspace/projects/marketplace" \
        --arg displayName "$display_name" \
        '.server.port = $port
        | .wecom.botId = $botId
        | .wecom.secret = $secret
        | .wecom.ownerId = $ownerId
        | .wecom.ownerName = $ownerName
        | .marketplace.source = $marketplace
        | .odcDisplayName = $displayName' \
        "$settings_path" >"$tmp"
    run_root cp "$tmp" "$settings_path"
    rm -f "$tmp"
    run_root chown "${username}:odc-cloud" "$settings_path"
    echo "已更新 ${settings_path}"
}

cmd_status() {
    local username=$1
    local settings_path initialized=false init_json

    validate_username "$username"
    settings_path=$(settings_path_for "$username")
    if run_in_container_user "$username" "$(container_nvm_preamble)
command -v odc >/dev/null 2>&1"; then
        initialized=true
    fi
    if [ "$initialized" = true ]; then
        init_json=true
    else
        init_json=false
    fi
    # status 不依赖宿主机 jq，避免未安装 jq 时误判
    printf '{"username":"%s","settings_path":"%s","initialized":%s}\n' \
        "$username" "$settings_path" "$init_json"
}

cmd_get_config() {
    local username=$1 default_port

    validate_username "$username"
    default_port=$(default_odc_port "$username")

    run_in_container_user "$username" "python3 -c \"
import json
path='${CONTAINER_SETTINGS_PATH}'
username='${username}'
default_port=${default_port}
try:
    with open(path, encoding='utf-8') as f:
        s = json.load(f)
except FileNotFoundError:
    print(json.dumps({'username': username, 'found': False, 'config': None}, ensure_ascii=False))
    raise SystemExit(0)
wecom = s.get('wecom') or {}
server = s.get('server') or {}
port = server.get('port')
if not isinstance(port, int):
    port = default_port
print(json.dumps({
    'username': username,
    'found': True,
    'config': {
        'default_agent': s.get('defaultAgent') or 'claude',
        'wecom_bot_id': wecom.get('botId') or '',
        'wecom_secret': wecom.get('secret') or '',
        'wecom_owner_id': wecom.get('ownerId') or '',
        'wecom_owner_name': wecom.get('ownerName') or '',
        'odc_port': port,
        'odc_display_name': s.get('odcDisplayName') or f'{username}@odc-cloud',
    },
}, ensure_ascii=False))
\""
}

cmd_odc_server_status() {
    local username=$1 port initialized=false status=stop

    validate_username "$username"

    if run_in_container_user "$username" "$(container_nvm_preamble)
command -v odc >/dev/null 2>&1"; then
        initialized=true
    fi

    if [ "$initialized" != true ]; then
        printf '{"username":"%s","initialized":false,"odc_port":null,"status":"unavailable"}\n' "$username"
        return 0
    fi

    port=$(read_odc_port_from_settings "$username")
    if [ -n "${CONTAINER_IP:-}" ] && [ "$CONTAINER_IP" != "-" ]; then
        container_ip="$CONTAINER_IP"
    else
        container_ip=$(get_machine_container_ip "$(machine_from_user "$username")" 2>/dev/null || true)
    fi
    if [ -n "$container_ip" ] && tcp_port_open "$container_ip" "$port"; then
        status=active
    fi

    printf '{"username":"%s","initialized":true,"odc_port":%s,"status":"%s"}\n' \
        "$username" "$port" "$status"
}

cmd_start_odc_server() {
    local username=$1

    validate_username "$username"
    if ! run_in_container_user "$username" "$(container_nvm_preamble)
command -v odc >/dev/null 2>&1"; then
        echo "错误：未找到 odc 命令，请先初始化 ODC 环境" >&2
        return 1
    fi

    echo ">>> 启动 ODC 服务（pm2: odc-server）"
    run_in_container_user "$username" "$(container_nvm_preamble)
        if pm2 describe odc-server >/dev/null 2>&1; then
            pm2 delete odc-server
            echo '已从 pm2 移除旧的 odc-server 任务'
        fi
        pm2 start odc --name odc-server -- server start
        sleep 1
        pm2 describe odc-server
    "
    echo "=== ODC 服务已启动 ==="
}

cmd_stop_odc_server() {
    local username=$1

    validate_username "$username"

    echo ">>> 停止 ODC 服务（pm2: odc-server）"
    run_in_container_user "$username" "$(container_nvm_preamble)
        if pm2 describe odc-server >/dev/null 2>&1; then
            pm2 delete odc-server
            echo '已从 pm2 移除 odc-server'
        else
            echo 'pm2 中不存在 odc-server 任务，无需操作'
        fi
    "
    echo "=== ODC 服务已停止 ==="
}

parse_config_flags() {
    AGENT=""
    WECOM_BOT_ID=""
    WECOM_SECRET=""
    WECOM_OWNER_ID=""
    WECOM_OWNER_NAME=""
    ODC_PORT=""
    ODC_DISPLAY_NAME=""

    while [ $# -gt 0 ]; do
        case "$1" in
            --agent)
                AGENT=$2
                shift 2
                ;;
            --wecom-bot-id)
                WECOM_BOT_ID=$2
                shift 2
                ;;
            --wecom-secret)
                WECOM_SECRET=$2
                shift 2
                ;;
            --wecom-owner-id)
                WECOM_OWNER_ID=$2
                shift 2
                ;;
            --wecom-owner-name)
                WECOM_OWNER_NAME=$2
                shift 2
                ;;
            --odc-port)
                ODC_PORT=$2
                shift 2
                ;;
            --odc-display-name)
                ODC_DISPLAY_NAME=$2
                shift 2
                ;;
            *)
                echo "未知选项: $1" >&2
                usage
                exit 1
                ;;
        esac
    done
}

validate_config_flags() {
    local username=$1
    if [ -z "$AGENT" ]; then
        echo "错误：缺少 --agent" >&2
        exit 1
    fi
    if [ -z "$ODC_PORT" ]; then
        ODC_PORT=$(default_odc_port "$username")
    fi
    if [ -z "$ODC_DISPLAY_NAME" ]; then
        ODC_DISPLAY_NAME="${username}@odc-cloud"
    fi
}

cmd_init() {
    local username=$1
    shift

    validate_username "$username"
    parse_config_flags "$@"
    validate_config_flags "$username"

    echo "=== ODC 环境初始化：${username} ==="
    sync_marketplace "$username"
    ensure_container_base_packages "$username"
    install_nvm_and_node "$username"
    install_global_npm_packages "$username"
    install_agent_cli "$username" "$AGENT"
    write_settings_json "$username" "$AGENT" "$WECOM_BOT_ID" "$WECOM_SECRET" \
        "$WECOM_OWNER_ID" "$WECOM_OWNER_NAME" "$ODC_PORT" "$ODC_DISPLAY_NAME"
    echo "=== 初始化完成 ==="
    echo "提示：请在「端口转发」页手动映射 ODC 端口 ${ODC_PORT}"
}

cmd_apply_config() {
    local username=$1
    shift
    local settings_path

    validate_username "$username"
    parse_config_flags "$@"
    validate_config_flags "$username"
    settings_path=$(settings_path_for "$username")

    echo "=== ODC 环境配置：${username} ==="
    update_settings_json "$username" "$settings_path" "$WECOM_BOT_ID" "$WECOM_SECRET" \
        "$WECOM_OWNER_ID" "$WECOM_OWNER_NAME" "$ODC_PORT" "$ODC_DISPLAY_NAME"
    echo "=== 配置更新完成 ==="
}

# --- main ---
CMD=${1:-}
shift || true

case "$CMD" in
    status)
        [ $# -lt 1 ] && { usage; exit 1; }
        cmd_status "$1"
        ;;
    show)
        [ $# -lt 1 ] && { usage; exit 1; }
        cmd_get_config "$1"
        ;;
    odc-status)
        [ $# -lt 1 ] && { usage; exit 1; }
        cmd_odc_server_status "$1"
        ;;
    start-odc)
        [ $# -lt 1 ] && { usage; exit 1; }
        require_root_or_sudo
        cmd_start_odc_server "$1"
        ;;
    stop-odc)
        [ $# -lt 1 ] && { usage; exit 1; }
        require_root_or_sudo
        cmd_stop_odc_server "$1"
        ;;
    init)
        [ $# -lt 1 ] && { usage; exit 1; }
        require_root_or_sudo
        USERNAME=$1
        shift
        cmd_init "$USERNAME" "$@"
        ;;
    apply)
        [ $# -lt 1 ] && { usage; exit 1; }
        require_root_or_sudo
        USERNAME=$1
        shift
        cmd_apply_config "$USERNAME" "$@"
        ;;
    *)
        usage
        exit 1
        ;;
esac
