#!/usr/bin/env bash
# 创建宿主机用户 + systemd-nspawn 开发容器（SSH 直连容器，不依赖 machinectl）
if [ -z "${BASH_VERSION:-}" ]; then
    echo "请使用 bash 运行: bash $0 ..." >&2
    exit 1
fi
set -eo pipefail
set +H 2>/dev/null || true

# ---------------------------------------------------------------------------
# 路径与配置
# ---------------------------------------------------------------------------
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NSPAWN_CONFIG_DIR="${NSPAWN_CONFIG_DIR:-${SCRIPT_DIR}/../nspawn}"

WORKSPACE="/workspace/users"
SHARED_TOOLS="/workspace/shared/tools"
CHROOT_BASE="/var/lib/machines"
BASE_UID=2001
MAX_MANAGED_UID=2999
MANAGED_GROUP="odc-cloud"
SSH_PORT_BASE=20000
QUOTA_SOFT_GB=40
QUOTA_HARD_GB=45
DEFAULT_PASSWORD="123456"
DEBOOTSTRAP_SUITE="jammy"
DEBOOTSTRAP_MIRROR="http://archive.ubuntu.com/ubuntu"
SSH_PASSWORD_AUTH="yes"
QUOTA_SOFT_KB=0
QUOTA_HARD_KB=0
LAST_CONTAINER_IP=""

load_container_config() {
    local conf="${NSPAWN_CONFIG_DIR}/container.conf"
    if [ -f "$conf" ]; then
        # shellcheck disable=SC1090
        set -a
        source "$conf"
        set +a
    fi
    QUOTA_SOFT_KB=$((QUOTA_SOFT_GB * 1024 * 1024))
    QUOTA_HARD_KB=$((QUOTA_HARD_GB * 1024 * 1024))
}

require_container_config() {
    if [ ! -f "${NSPAWN_CONFIG_DIR}/container.conf" ]; then
        echo "错误：找不到 ${NSPAWN_CONFIG_DIR}/container.conf" >&2
        echo "请将 infra/nspawn/ 与脚本一同部署，或设置 NSPAWN_CONFIG_DIR" >&2
        exit 1
    fi
    if [ ! -f "${NSPAWN_CONFIG_DIR}/debootstrap-packages.txt" ]; then
        echo "错误：找不到 ${NSPAWN_CONFIG_DIR}/debootstrap-packages.txt" >&2
        exit 1
    fi
    load_container_config
}

# ---------------------------------------------------------------------------
# 通用工具
# ---------------------------------------------------------------------------
trim_ws() {
    local s=$1
    s="${s#"${s%%[![:space:]]*}"}"
    s="${s%"${s##*[![:space:]]}"}"
    printf '%s' "$s"
}

require_user_exists() {
    local username=$1
    if ! id "$username" >/dev/null 2>&1; then
        echo "错误：用户 $username 不存在" >&2
        exit 1
    fi
}

is_all_users_target() {
    local target=${1:-}
    [ -z "$target" ] || [ "$target" = "--all" ]
}

foreach_workspace_user() {
    local dir u
    for dir in "${WORKSPACE}"/*/; do
        [ -d "$dir" ] || continue
        u=$(basename "$dir")
        "$@" "$u"
    done
}

dispatch_user_target() {
    local target=$1
    shift
    if is_all_users_target "$target"; then
        foreach_workspace_user "$@"
    else
        require_user_exists "$target"
        "$@" "$target"
    fi
}

user_machine() {
    printf 'dev-%s' "$1"
}

machine_nspawn_cfg() {
    printf '/etc/systemd/nspawn/%s.nspawn' "$1"
}

machine_rootfs() {
    printf '%s/%s' "$CHROOT_BASE" "$1"
}

user_workspace() {
    printf '%s/%s' "$WORKSPACE" "$1"
}

# ---------------------------------------------------------------------------
# debootstrap / dotfiles
# ---------------------------------------------------------------------------
run_debootstrap() {
    local machine_dir=$1
    local pkg_file="${NSPAWN_CONFIG_DIR}/debootstrap-packages.txt"
    local include_list line
    local -a packages=()

    while IFS= read -r line || [ -n "$line" ]; do
        line=$(trim_ws "${line%%#*}")
        [ -n "$line" ] && packages+=("$line")
    done < "$pkg_file"

    if [ ${#packages[@]} -eq 0 ]; then
        echo "错误：${pkg_file} 未包含任何软件包" >&2
        exit 1
    fi

    include_list=$(IFS=,; echo "${packages[*]}")
    echo "debootstrap ${DEBOOTSTRAP_SUITE}（packages: ${include_list}）..."
    sudo debootstrap --include="${include_list}" "$DEBOOTSTRAP_SUITE" "$machine_dir" "$DEBOOTSTRAP_MIRROR"
}

ensure_user_dotfiles() {
    local username=$1
    local home skel f src dest

    home=$(user_workspace "$username")
    skel="${NSPAWN_CONFIG_DIR}/skel"

    if [ ! -d "$skel" ]; then
        echo "警告：未找到 skel 目录 ${skel}，跳过 dotfiles" >&2
        return 0
    fi

    for f in .bashrc .profile .bash_profile; do
        src="${skel}/${f}"
        dest="${home}/${f}"
        [ -f "$src" ] || continue
        [ -f "$dest" ] && continue
        sudo cp "$src" "$dest"
        sudo chown "${username}:${MANAGED_GROUP}" "$dest"
        sudo chmod 644 "$dest"
        echo "已初始化 ${dest}"
    done
}

write_shared_tools_profile() {
    local dest=$1
    sudo tee "$dest" >/dev/null <<'PROFILE_EOF'
# 公共工具目录（宿主机 BindReadOnly 挂载）
if [ -d /workspace/shared/tools/bin ]; then
    case ":${PATH}:" in
        *":/workspace/shared/tools/bin:"*) ;;
        *) PATH="/workspace/shared/tools/bin:${PATH}" ;;
    esac
    export PATH
fi
PROFILE_EOF
    sudo chmod 644 "$dest"
}

# ---------------------------------------------------------------------------
# 宿主机用户
# ---------------------------------------------------------------------------
ensure_managed_group() {
    if ! getent group "$MANAGED_GROUP" >/dev/null 2>&1; then
        sudo groupadd "$MANAGED_GROUP"
        echo "已创建用户组 ${MANAGED_GROUP}"
    fi
}

is_uid_taken() {
    # 勿在匹配分支 exit 后再 END exit 1——END 仍会执行并覆盖退出码，导致永远判为「未占用」
    getent passwd | awk -F: -v u="$1" '($3 == u) { found = 1 } END { exit(found ? 0 : 1) }'
}

# 从 BASE_UID 起向后扫描，取第一个未被 /etc/passwd 占用的 UID
get_next_uid() {
    local uid
    for ((uid = BASE_UID; uid <= MAX_MANAGED_UID; uid++)); do
        if ! is_uid_taken "$uid"; then
            echo "$uid"
            return 0
        fi
    done
    echo "错误：可分配 UID 已用尽（${BASE_UID}-${MAX_MANAGED_UID}）" >&2
    exit 1
}

get_ssh_publish_port() {
    echo $((SSH_PORT_BASE + $1))
}

setup_host_user() {
    local username=$1
    local uid=$2
    local home

    home=$(user_workspace "$username")
    ensure_managed_group
    sudo useradd -m -d "$home" -u "$uid" -g "$MANAGED_GROUP" -s /bin/bash "$username"
    echo "${username}:${DEFAULT_PASSWORD}" | sudo chpasswd
    echo "宿主机用户 $username 创建完成，UID=$uid，组=${MANAGED_GROUP}，HOME=${home}"

    sudo mkdir -p "${home}/projects" "${home}/.cache" "${home}/.config" "${home}/.ssh"
    sudo chown -R "${username}:${MANAGED_GROUP}" "$home"
    sudo chmod 700 "$home" "${home}/.ssh"
    sudo chmod 755 "${home}/projects"

    ensure_user_dotfiles "$username"

    if [ ! -f "${home}/.ssh/id_ed25519" ]; then
        sudo -u "$username" ssh-keygen -t ed25519 -f "${home}/.ssh/id_ed25519" -N ""
        sudo chmod 600 "${home}/.ssh/id_ed25519"
        sudo chmod 644 "${home}/.ssh/id_ed25519.pub"
    fi
    if [ ! -f "${home}/.ssh/authorized_keys" ]; then
        sudo touch "${home}/.ssh/authorized_keys"
        sudo chmod 600 "${home}/.ssh/authorized_keys"
        sudo chown "${username}:${MANAGED_GROUP}" "${home}/.ssh/authorized_keys"
    fi

    sudo setquota -u "$username" "$QUOTA_SOFT_KB" "$QUOTA_HARD_KB" 0 0 /
}

# ---------------------------------------------------------------------------
# 容器网络：IP 发现
# ---------------------------------------------------------------------------
get_default_egress_iface() {
    ip -4 route show default 2>/dev/null | awk '{print $5; exit}'
}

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

wait_for_machine_container_ip() {
    local machine=$1 tries=${2:-30} i ip
    for ((i = 1; i <= tries; i++)); do
        ip=$(get_machine_container_ip "$machine" 2>/dev/null || true)
        if [ -n "$ip" ]; then
            echo "$ip"
            return 0
        fi
        sleep 1
    done
    return 1
}

get_ve_iface_for_ip() {
    ip route get "$1" 2>/dev/null \
        | awk '{for (i = 1; i <= NF; i++) if ($i == "dev") { print $(i + 1); exit }}'
}

# ---------------------------------------------------------------------------
# 容器网络：iptables
# ---------------------------------------------------------------------------
remove_iptables_rules_by_pattern() {
    local table=$1 chain=$2 pattern=$3
    local n rule
    local -a to_delete=()

    n=0
    while IFS= read -r rule; do
        [[ "$rule" != -A* ]] && continue
        n=$((n + 1))
        [[ "$rule" == *"$pattern"* ]] && to_delete+=("$n")
    done < <(sudo iptables -t "$table" -S "$chain" 2>/dev/null || true)

    for ((n = ${#to_delete[@]} - 1; n >= 0; n--)); do
        sudo iptables -t "$table" -D "$chain" "${to_delete[n]}" 2>/dev/null || true
    done
}

iptables_add_once() {
    local table=$1 action=$2
    shift 2
    if sudo iptables -t "$table" -C "$@" 2>/dev/null; then
        return 0
    fi
    sudo iptables -t "$table" "$action" "$@"
}

remove_machine_forward_rules() {
    local machine=$1 tag
    local -a tags=(
        nspawn-fwd-ssh nspawn-fwd-ssh-rtn nspawn-fwd-egress
        nspawn-fwd-in-rtn nspawn-fwd-in nspawn-fwd-out
    )
    for tag in "${tags[@]}"; do
        remove_iptables_rules_by_pattern filter DOCKER-USER "${tag}:${machine}"
    done
}

remove_ssh_port_rules() {
    local port=$1
    remove_iptables_rules_by_pattern nat PREROUTING "dport ${port}"
    remove_iptables_rules_by_pattern nat OUTPUT "dport ${port}"
}

remove_machine_network_rules() {
    local machine=$1 uid=$2
    remove_machine_forward_rules "$machine"
    remove_iptables_rules_by_pattern nat POSTROUTING "nspawn-hairpin:${machine}"
    remove_iptables_rules_by_pattern nat POSTROUTING "nspawn-nat:${machine}"
    [ -n "$uid" ] && remove_ssh_port_rules "$(get_ssh_publish_port "$uid")"
}

ensure_machine_ssh_port() {
    local machine=$1 uid=$2 container_ip=${3:-} port ensif

    port=$(get_ssh_publish_port "$uid")
    if [ -z "$container_ip" ]; then
        container_ip=$(get_machine_container_ip "$machine" 2>/dev/null || true)
    fi
    if [ -z "$container_ip" ]; then
        echo "警告：容器 $machine 未获取到 IP，跳过 SSH 端口发布"
        return 0
    fi

    remove_ssh_port_rules "$port"
    ensif=$(get_default_egress_iface)

    if [ -n "$ensif" ]; then
        iptables_add_once nat -A PREROUTING -i "$ensif" -p tcp --dport "$port" \
            -m comment --comment "nspawn-ssh:${machine}" \
            -j DNAT --to-destination "${container_ip}:22"
    fi
    iptables_add_once nat -A OUTPUT -p tcp --dport "$port" -d 127.0.0.0/8 \
        -m comment --comment "nspawn-ssh-lo:${machine}" \
        -j DNAT --to-destination "${container_ip}:22"
    iptables_add_once nat -A OUTPUT -p tcp --dport "$port" ! -d 127.0.0.0/8 \
        -m comment --comment "nspawn-ssh:${machine}" \
        -j DNAT --to-destination "${container_ip}:22"

    echo "SSH 端口已发布：${port} -> ${container_ip}:22"
}

ensure_host_nspawn_sysctl() {
    sudo sysctl -w net.ipv4.ip_forward=1 >/dev/null
    sudo sysctl -w net.ipv4.conf.all.route_localnet=1 >/dev/null
    local sysctl_file="/etc/sysctl.d/99-nspawn-forward.conf"
    if [ ! -f "$sysctl_file" ] || ! grep -q route_localnet "$sysctl_file"; then
        cat <<'SYSCTL_EOF' | sudo tee "$sysctl_file" >/dev/null
net.ipv4.ip_forward=1
net.ipv4.conf.all.route_localnet=1
SYSCTL_EOF
    fi
}

remove_broken_nspawn_merge_dropin() {
    local dropin="/etc/systemd/system/systemd-nspawn@.service.d/merge-settings.conf"
    if [ -f "$dropin" ] && grep -q 'settings=merge' "$dropin"; then
        sudo rm -f "$dropin"
        sudo systemctl daemon-reload
        echo "已移除不兼容的 nspawn merge-settings drop-in"
    fi
}

setup_host_nspawn_network_once() {
    ensure_host_nspawn_sysctl
    remove_broken_nspawn_merge_dropin
    local marker="/var/lib/machines/.nspawn-host-network-init"
    if [ -f "$marker" ]; then
        return 0
    fi
    sudo touch "$marker"
    echo "宿主机 nspawn 网络基线已配置（ip_forward、route_localnet）"
}

ensure_machine_nat() {
    local machine=$1
    local ensif container_ip ve_iface

    LAST_CONTAINER_IP=""
    ensif=$(get_default_egress_iface)
    if [ -z "$ensif" ]; then
        echo "警告：无法检测默认出口网卡，跳过 NAT 规则" >&2
        return 1
    fi

    container_ip=$(wait_for_machine_container_ip "$machine" 30 || true)
    if [ -z "$container_ip" ]; then
        echo "警告：容器 $machine 未获取到 IP，跳过 NAT 规则" >&2
        return 1
    fi

    ve_iface=$(get_ve_iface_for_ip "$container_ip")
    if [ -z "$ve_iface" ]; then
        echo "警告：无法解析容器 $container_ip 对应的 veth 接口" >&2
        return 1
    fi

    remove_machine_forward_rules "$machine"

    sudo iptables -t filter -I DOCKER-USER 1 -o "$ve_iface" -p tcp -d "${container_ip}/32" --dport 22 \
        -m comment --comment "nspawn-fwd-ssh:${machine}" -j ACCEPT
    sudo iptables -t filter -I DOCKER-USER 1 -i "$ve_iface" -s "${container_ip}/32" \
        -m conntrack --ctstate RELATED,ESTABLISHED \
        -m comment --comment "nspawn-fwd-ssh-rtn:${machine}" -j ACCEPT
    sudo iptables -t filter -I DOCKER-USER 1 -i "$ve_iface" -o "$ensif" -s "${container_ip}/32" \
        -m comment --comment "nspawn-fwd-egress:${machine}" -j ACCEPT
    sudo iptables -t filter -I DOCKER-USER 1 -i "$ensif" -o "$ve_iface" -d "${container_ip}/32" \
        -m conntrack --ctstate RELATED,ESTABLISHED \
        -m comment --comment "nspawn-fwd-in-rtn:${machine}" -j ACCEPT

    remove_iptables_rules_by_pattern nat POSTROUTING "nspawn-hairpin:${machine}"
    iptables_add_once nat -A POSTROUTING -o "$ve_iface" -d "${container_ip}/32" \
        -m comment --comment "nspawn-hairpin:${machine}" -j MASQUERADE

    remove_iptables_rules_by_pattern nat POSTROUTING "nspawn-nat:${machine}"
    iptables_add_once nat -A POSTROUTING -o "$ensif" -s "${container_ip}/32" \
        -m comment --comment "nspawn-nat:${machine}" -j MASQUERADE

    LAST_CONTAINER_IP="$container_ip"
    echo "NAT/FORWARD 已配置：$ve_iface <-> $ensif（容器 IP $container_ip）"
}

# ---------------------------------------------------------------------------
# 容器 rootfs / nspawn 配置
# ---------------------------------------------------------------------------
disable_container_networkd_wait_online() {
    local machine_dir=$1
    sudo systemctl --root="$machine_dir" disable systemd-networkd-wait-online.service 2>/dev/null || true
    sudo rm -f "${machine_dir}/etc/systemd/system/network-online.target.wants/systemd-networkd-wait-online.service"
}

configure_container_rootfs() {
    local machine_dir=$1 username=$2 uid=$3
    local setup_script setup_path

    setup_script=$(mktemp)
    setup_path="${machine_dir}/root/container-setup.sh"

    cat >"$setup_script" <<'SETUP_EOF'
#!/bin/bash
if getent group @USERNAME@ >/dev/null; then
    true
else
    groupadd --gid @UID@ @USERNAME@
fi
if getent passwd @USERNAME@ >/dev/null; then
    usermod -u @UID@ -g @USERNAME@ -d /workspace -s /bin/bash @USERNAME@
else
    useradd -M -u @UID@ -g @USERNAME@ -d /workspace -s /bin/bash @USERNAME@
fi
mkdir -p /workspace
chown @USERNAME@:@USERNAME@ /workspace
echo "@USERNAME@ ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/90-@USERNAME@
chmod 440 /etc/sudoers.d/90-@USERNAME@
echo "@USERNAME@:@PASSWORD@" | chpasswd
cat > /etc/profile.d/shared-tools.sh <<'PROFILE_EOF'
# 公共工具目录（宿主机 BindReadOnly 挂载）
if [ -d /workspace/shared/tools/bin ]; then
    case ":${PATH}:" in
        *":/workspace/shared/tools/bin:"*) ;;
        *) PATH="/workspace/shared/tools/bin:${PATH}" ;;
    esac
    export PATH
fi
PROFILE_EOF
chmod 644 /etc/profile.d/shared-tools.sh
if [ "@SSH_PASSWORD_AUTH@" = "yes" ]; then
    mkdir -p /etc/ssh/sshd_config.d
    cat > /etc/ssh/sshd_config.d/99-password-auth.conf <<'SSHD_EOF'
PasswordAuthentication yes
KbdInteractiveAuthentication yes
PubkeyAuthentication yes
SSHD_EOF
    chmod 644 /etc/ssh/sshd_config.d/99-password-auth.conf
fi
SETUP_EOF
    sed -i \
        -e "s/@USERNAME@/${username}/g" \
        -e "s/@UID@/${uid}/g" \
        -e "s/@PASSWORD@/${DEFAULT_PASSWORD}/g" \
        -e "s/@SSH_PASSWORD_AUTH@/${SSH_PASSWORD_AUTH}/g" \
        "$setup_script"

    sudo cp "$setup_script" "$setup_path"
    sudo chmod 700 "$setup_path"
    rm -f "$setup_script"

    if ! sudo systemd-nspawn -D "$machine_dir" -u root /bin/bash /root/container-setup.sh; then
        sudo rm -f "$setup_path"
        echo "错误：容器 rootfs 配置命令执行失败" >&2
        return 1
    fi
    sudo rm -f "$setup_path"

    sudo env LANG=C systemctl enable systemd-networkd systemd-networkd.socket ssh --root="$machine_dir"
    disable_container_networkd_wait_online "$machine_dir"

    if ! sudo grep -q "^${username}:" "$machine_dir/etc/passwd"; then
        echo "错误：容器内未创建用户 ${username}" >&2
        return 1
    fi
}

ensure_shared_tools_on_host() {
    sudo mkdir -p "${SHARED_TOOLS}/bin"
    sudo chmod 755 /workspace/shared "${SHARED_TOOLS}" "${SHARED_TOOLS}/bin"
}

ensure_nspawn_shared_tools_bind() {
    local machine=$1
    local cfg
    cfg=$(machine_nspawn_cfg "$machine")

    [ -f "$cfg" ] || return 0
    grep -qE '^BindReadOnly=.*/workspace/shared/tools' "$cfg" && return 0
    if grep -q '^\[Files\]' "$cfg"; then
        sudo sed -i "/^\[Files\]/a BindReadOnly=${SHARED_TOOLS}:/workspace/shared/tools" "$cfg"
        echo "已在 ${cfg} 追加公共工具 BindReadOnly"
    fi
}

write_nspawn_config() {
    local machine=$1 username=$2

    ensure_shared_tools_on_host
    sudo mkdir -p /etc/systemd/nspawn
    sudo tee "$(machine_nspawn_cfg "$machine")" >/dev/null <<NSPAWN_EOF
[Exec]
LinkJournal=no
PrivateUsers=no
Boot=yes

[Files]
Bind=${WORKSPACE}/${username}:/workspace
BindReadOnly=${SHARED_TOOLS}:/workspace/shared/tools

[Network]
VirtualEthernet=yes
NSPAWN_EOF
}

sanitize_nspawn_config() {
    local machine=$1
    local cfg changed=0
    cfg=$(machine_nspawn_cfg "$machine")

    [ -f "$cfg" ] || return 0
    if grep -qE '^User=' "$cfg"; then
        sudo sed -i '/^User=/d' "$cfg"
        changed=1
    fi
    if grep -qE '^Register=' "$cfg"; then
        sudo sed -i '/^Register=/d' "$cfg"
        changed=1
    fi
    if [ "$changed" -eq 1 ]; then
        echo "已修正 ${cfg}（Boot 容器移除 User/Register）"
    fi
}

ensure_nspawn_register_config() {
    sanitize_nspawn_config "$1"
}

install_shared_tools_profile() {
    local machine=$1
    local machine_dir profile

    machine_dir=$(machine_rootfs "$machine")
    profile="${machine_dir}/etc/profile.d/shared-tools.sh"

    [ -d "${machine_dir}/etc/profile.d" ] || return 0
    [ -f "$profile" ] && grep -q 'shared/tools/bin' "$profile" && return 0
    write_shared_tools_profile "$profile"
}

enable_and_start_machine() {
    local machine=$1 uid=$2
    local machine_dir

    machine_dir=$(machine_rootfs "$machine")
    remove_broken_nspawn_merge_dropin
    [ -d "$machine_dir" ] && disable_container_networkd_wait_online "$machine_dir"
    ensure_nspawn_register_config "$machine"
    sudo systemctl daemon-reload
    sudo systemctl enable "systemd-nspawn@${machine}.service"
    if ! sudo systemctl restart "systemd-nspawn@${machine}.service"; then
        echo "警告：systemd-nspawn@${machine} 启动失败" >&2
        sudo journalctl -u "systemd-nspawn@${machine}.service" -n 15 --no-pager >&2 || true
        return 1
    fi
    ensure_machine_nat "$machine" || true
    ensure_machine_ssh_port "$machine" "$uid" "$LAST_CONTAINER_IP"
}

# ---------------------------------------------------------------------------
# 用户生命周期
# ---------------------------------------------------------------------------
create_user() {
    local username=$1

    if id "$username" >/dev/null 2>&1; then
        echo "用户 $username 已存在 (UID=$(id -u "$username"))，跳过"
        return
    fi

    require_container_config
    load_container_config
    setup_host_nspawn_network_once

    local uid machine machine_dir container_ip ssh_port
    uid=$(get_next_uid)
    machine=$(user_machine "$username")
    machine_dir=$(machine_rootfs "$machine")

    setup_host_user "$username" "$uid"

    sudo rm -rf "$machine_dir" 2>/dev/null || true
    echo "正在创建 systemd-nspawn 容器 $machine ..."
    sudo mkdir -p "$machine_dir"

    run_debootstrap "$machine_dir"

    echo "验证容器初始化..."
    sudo systemd-nspawn -D "$machine_dir" -u root /bin/true

    echo "配置容器内环境..."
    configure_container_rootfs "$machine_dir" "$username" "$uid"
    write_nspawn_config "$machine" "$username"
    enable_and_start_machine "$machine" "$uid"

    container_ip="${LAST_CONTAINER_IP:-$(get_machine_container_ip "$machine" 2>/dev/null || true)}"
    ssh_port=$(get_ssh_publish_port "$uid")
    echo ""
    echo "用户 $username 配置完成"
    echo "  容器名:     $machine"
    echo "  容器 IP:    ${container_ip:-（容器未运行或 networkd 未就绪）}"
    echo "  SSH 端口:   ${ssh_port}（20000+UID，映射到容器 :22）"
    echo "  工作目录:   /workspace（Bind 自 ${WORKSPACE}/${username}）"
    echo "  SSH:        ssh -p ${ssh_port} ${username}@<宿主机IP>"
    echo "  VS Code:    HostName <宿主机IP>; Port ${ssh_port}; User ${username}"
    echo "  公钥路径:   ${WORKSPACE}/${username}/.ssh/authorized_keys"
    echo "  公共工具:   /workspace/shared/tools（只读，PATH 含 bin/）"
}

delete_user() {
    local username=$1
    local machine machine_dir

    machine=$(user_machine "$username")
    machine_dir=$(machine_rootfs "$machine")

    if id "$username" >/dev/null 2>&1; then
        remove_machine_network_rules "$machine" "$(id -u "$username")"
    fi

    sudo systemctl stop "systemd-nspawn@${machine}.service" 2>/dev/null || true
    sudo systemctl disable "systemd-nspawn@${machine}.service" 2>/dev/null || true
    sudo machinectl terminate "$machine" 2>/dev/null || true

    sudo rm -f "$(machine_nspawn_cfg "$machine")"
    sudo rm -rf "$machine_dir"

    if id "$username" >/dev/null 2>&1; then
        sudo userdel "$username"
        echo "宿主机用户 $username 已删除"
    fi
    sudo rm -rf "$(user_workspace "$username")"
    echo "容器 $machine 与 workspace 已删除"
}

list_user_candidates() {
    if ! getent group "$MANAGED_GROUP" >/dev/null 2>&1; then
        return 0
    fi
    local managed_gid
    managed_gid=$(getent group "$MANAGED_GROUP" | awk -F: '{print $3}')
    {
        getent passwd | awk -F: -v g="$managed_gid" '$4 == g { print $1 }'
        getent group "$MANAGED_GROUP" | awk -F: '{
            split($4, members, ",")
            for (i in members) if (members[i] != "") print members[i]
        }'
    } | sort -u
}

list_users() {
    local user shell_user usage machine ip ssh_port home_dir
    echo "=== 当前用户列表 ==="
    while IFS= read -r user; do
        [ -n "$user" ] || continue
        shell_user=$(id -u "$user" 2>/dev/null || echo "N/A")
        home_dir=$(user_workspace "$user")
        if [ -d "$home_dir" ] && [ -r "$home_dir" ]; then
            usage=$(du -sh "$home_dir" 2>/dev/null | awk '{print $1}') || usage="-"
        else
            usage="-"
        fi
        machine=$(user_machine "$user")
        ip=$(get_machine_container_ip "$machine" 2>/dev/null || echo "-")
        if [ "$shell_user" != "N/A" ]; then
            ssh_port=$(get_ssh_publish_port "$shell_user")
        else
            ssh_port="-"
        fi
        echo "$user (UID=$shell_user, SSH端口=$ssh_port, 使用=$usage, 容器=$machine, IP=$ip)"
    done < <(list_user_candidates)
    if [ "${QUIET_LIST:-}" != "1" ]; then
        echo ""
        echo "=== 配额使用情况 ==="
        sudo repquota / 2>/dev/null || echo "（repquota 不可用）"
    fi
}

skip_unless_user_has_container() {
    local username=$1
    local machine
    machine=$(user_machine "$username")

    if ! id "$username" >/dev/null 2>&1; then
        echo "跳过 ${username}：用户不存在"
        return 1
    fi
    if [ ! -f "$(machine_nspawn_cfg "$machine")" ]; then
        echo "跳过 ${username}：容器配置不存在"
        return 1
    fi
    return 0
}

fix_nat_one() {
    local username=$1
    local machine

    skip_unless_user_has_container "$username" || return 0
    machine=$(user_machine "$username")

    remove_broken_nspawn_merge_dropin
    ensure_host_nspawn_sysctl
    ensure_nspawn_register_config "$machine"
    ensure_machine_nat "$machine" || true
    ensure_machine_ssh_port "$machine" "$(id -u "$username")" "$LAST_CONTAINER_IP"
}

fix_nat() {
    load_container_config
    dispatch_user_target "$1" fix_nat_one
}

fix_dotfiles_one() {
    local username=$1
    if ! id "$username" >/dev/null 2>&1; then
        echo "跳过 ${username}：用户不存在"
        return 0
    fi
    ensure_user_dotfiles "$username"
}

fix_dotfiles() {
    require_container_config
    dispatch_user_target "$1" fix_dotfiles_one
}

APPLY_SHARED_RESTARTED=0

apply_shared_one() {
    local username=$1 machine

    skip_unless_user_has_container "$username" || return 0
    machine=$(user_machine "$username")

    ensure_nspawn_shared_tools_bind "$machine"
    install_shared_tools_profile "$machine"
    if systemctl is-active --quiet "systemd-nspawn@${machine}.service" 2>/dev/null; then
        sudo systemctl restart "systemd-nspawn@${machine}.service"
        APPLY_SHARED_RESTARTED=$((APPLY_SHARED_RESTARTED + 1))
        echo "已重启容器 ${machine}"
    fi
}

apply_shared_tools() {
    local target=${1:-}

    load_container_config
    ensure_shared_tools_on_host
    APPLY_SHARED_RESTARTED=0

    dispatch_user_target "$target" apply_shared_one

    echo "公共工具目录：${SHARED_TOOLS}（宿主机安装，容器内只读挂载）"
    [ "$APPLY_SHARED_RESTARTED" -gt 0 ] && echo "已重启 ${APPLY_SHARED_RESTARTED} 个容器使挂载生效"
}

usage() {
    cat <<EOF
用法:
  $0 create <用户名>
  $0 delete <用户名>
  $0 list
  $0 batch <u1,u2,u3>
  $0 fix-nat <用户名|--all>
  $0 apply-shared <用户名|--all>
  $0 fix <用户名|--all>

配置目录: ${NSPAWN_CONFIG_DIR}（container.conf、debootstrap-packages.txt、skel/）
EOF
}

main() {
    case "${1:-}" in
        create)
            [ -z "${2:-}" ] && { usage; exit 1; }
            create_user "$2"
            ;;
        delete)
            [ -z "${2:-}" ] && { usage; exit 1; }
            delete_user "$2"
            ;;
        list)
            load_container_config
            list_users
            ;;
        batch)
            [ -z "${2:-}" ] && { usage; exit 1; }
            require_container_config
            setup_host_nspawn_network_once
            local user
            IFS=',' read -r -a USERS <<<"$2"
            for user in "${USERS[@]}"; do
                user=$(trim_ws "$user")
                [ -n "$user" ] && create_user "$user"
            done
            echo "批量创建完成"
            ;;
        fix-nat)
            [ -z "${2:-}" ] && { usage; exit 1; }
            fix_nat "$2"
            ;;
        apply-shared)
            apply_shared_tools "${2:-}"
            ;;
        fix)
            fix_dotfiles "${2:-}"
            ;;
        *)
            usage
            exit 1
            ;;
    esac
}

main "$@"
