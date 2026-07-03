#!/usr/bin/env bash
# nspawn 容器端口转发：宿主机局域网 IP:端口 -> 容器 IP:端口（iptables DNAT + DOCKER-USER FORWARD）
if [ -z "${BASH_VERSION:-}" ]; then
    echo "请使用 bash 运行: bash $0 ..." >&2
    exit 1
fi
set -eo pipefail
set +H 2>/dev/null || true

WORKSPACE="/workspace/users"

usage() {
    cat <<'EOF'
用法:
  manage-port-forward.sh add <用户名> <宿主机端口> <容器端口> [选项]
  manage-port-forward.sh remove <用户名> <宿主机端口> [选项]
  manage-port-forward.sh list [用户名]

选项:
  --proto tcp|udp       协议，默认 tcp
  --iface <网卡>        入站网卡，默认取默认路由出口网卡（如 ens2f1）
  --lan-ip <IP>         仅当目标地址为该局域网 IP 时转发（可选，更精确）

示例:
  # 局域网访问 10.17.0.62:23005 -> 容器 8080
  manage-port-forward.sh add zhenqilai 23005 8080
  manage-port-forward.sh add zhenqilai 23005 8080 --lan-ip 10.17.0.62

  # 关闭转发
  manage-port-forward.sh remove zhenqilai 23005

  # 列出规则
  manage-port-forward.sh list
  manage-port-forward.sh list zhenqilai
EOF
}

require_root() {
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

validate_port() {
    local name=$1
    local port=$2
    if ! [[ "$port" =~ ^[0-9]+$ ]] || [ "$port" -lt 1 ] || [ "$port" -gt 65535 ]; then
        echo "错误：${name} 无效: ${port}（需 1-65535）" >&2
        exit 1
    fi
}

validate_proto() {
    case "$1" in
        tcp | udp) ;;
        *)
            echo "错误：协议必须是 tcp 或 udp" >&2
            exit 1
            ;;
    esac
}

machine_from_user() {
    local username=$1
    if ! id "$username" >/dev/null 2>&1; then
        echo "错误：用户 $username 不存在" >&2
        exit 1
    fi
    echo "dev-${username}"
}

get_default_egress_iface() {
    ip -4 route show default 2>/dev/null | awk '{print $5; exit}'
}

get_lan_ipv4() {
    local iface=${1:-}
    if [ -z "$iface" ]; then
        iface=$(get_default_egress_iface)
    fi
    if [ -z "$iface" ]; then
        return 1
    fi
    ip -4 -o addr show "$iface" 2>/dev/null | awk '{print $4}' | cut -d/ -f1 | head -1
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
        ip=$(run_root nsenter -t "$leader" -n ip -4 -o addr show "$iface" 2>/dev/null \
            | awk '{print $4}' | cut -d/ -f1 | head -1)
        if [ -n "$ip" ]; then
            echo "$ip"
            return 0
        fi
    done

    ip=$(run_root nsenter -t "$leader" -n ip -4 -o addr show scope global 2>/dev/null \
        | awk '{print $4}' | cut -d/ -f1 | head -1)
    if [ -n "$ip" ]; then
        echo "$ip"
        return 0
    fi
    return 1
}

get_ve_iface_for_ip() {
    local ip=$1
    ip route get "$ip" 2>/dev/null | awk '{for (i = 1; i <= NF; i++) if ($i == "dev") { print $(i + 1); exit }}'
}

ensure_ip_forward() {
    run_root sysctl -w net.ipv4.ip_forward=1 >/dev/null
    # 本机访问宿主机 LAN IP 时走 OUTPUT，需 route_localnet 使 DNAT 后的转发生效
    run_root sysctl -w net.ipv4.conf.all.route_localnet=1 >/dev/null
}

remove_iptables_rules_by_pattern() {
    local table=$1
    local chain=$2
    local pattern=$3
    local n rule
    local -a to_delete=()

    n=0
    while IFS= read -r rule; do
        [[ "$rule" != -A* ]] && continue
        n=$((n + 1))
        if [[ "$rule" == *"$pattern"* ]]; then
            to_delete+=("$n")
        fi
    done < <(run_root iptables -t "$table" -S "$chain" 2>/dev/null || true)

    for ((n = ${#to_delete[@]} - 1; n >= 0; n--)); do
        run_root iptables -t "$table" -D "$chain" "${to_delete[n]}" 2>/dev/null || true
    done
}

pf_tag() {
    local machine=$1
    local host_port=$2
    local proto=$3
    echo "nspawn-pf:${machine}:${host_port}:${proto}"
}

pf_fwd_tag() {
    local machine=$1
    local host_port=$2
    local proto=$3
    echo "nspawn-pf-fwd:${machine}:${host_port}:${proto}"
}

pf_fwd_rtn_tag() {
    local machine=$1
    local host_port=$2
    local proto=$3
    echo "nspawn-pf-fwd-rtn:${machine}:${host_port}:${proto}"
}

pf_fwd_in_tag() {
    local machine=$1
    local host_port=$2
    local proto=$3
    echo "nspawn-pf-fwd-in:${machine}:${host_port}:${proto}"
}

pf_tag_out_lo() {
    local machine=$1
    local host_port=$2
    local proto=$3
    echo "nspawn-pf-out-lo:${machine}:${host_port}:${proto}"
}

pf_tag_out() {
    local machine=$1
    local host_port=$2
    local proto=$3
    echo "nspawn-pf-out:${machine}:${host_port}:${proto}"
}

remove_port_forward() {
    local username=$1
    local host_port=$2
    local proto=${3:-tcp}
    local machine

    validate_port "宿主机端口" "$host_port"
    validate_proto "$proto"
    machine=$(machine_from_user "$username")

    remove_iptables_rules_by_pattern nat PREROUTING "$(pf_tag "$machine" "$host_port" "$proto")"
    remove_iptables_rules_by_pattern nat OUTPUT "$(pf_tag_out_lo "$machine" "$host_port" "$proto")"
    remove_iptables_rules_by_pattern nat OUTPUT "$(pf_tag_out "$machine" "$host_port" "$proto")"
    remove_iptables_rules_by_pattern filter DOCKER-USER "$(pf_fwd_tag "$machine" "$host_port" "$proto")"
    remove_iptables_rules_by_pattern filter DOCKER-USER "$(pf_fwd_rtn_tag "$machine" "$host_port" "$proto")"
    remove_iptables_rules_by_pattern filter DOCKER-USER "$(pf_fwd_in_tag "$machine" "$host_port" "$proto")"

    echo "已关闭转发：${username} 宿主机端口 ${host_port}/${proto}"
}

add_port_forward() {
    local username=$1
    local host_port=$2
    local container_port=$3
    local proto=${4:-tcp}
    local iface=${5:-}
    local lan_ip=${6:-}
    local machine container_ip ve_iface ensif tag fwd_tag rtn_tag fwd_in_tag out_lo_tag out_tag
    local -a preroute_args=() out_args=()

    validate_port "宿主机端口" "$host_port"
    validate_port "容器端口" "$container_port"
    validate_proto "$proto"
    require_root
    ensure_ip_forward

    machine=$(machine_from_user "$username")
    container_ip=$(get_machine_container_ip "$machine" 2>/dev/null || true)
    if [ -z "$container_ip" ]; then
        echo "错误：容器 $machine 未运行或未获取到 IP" >&2
        exit 1
    fi

    ve_iface=$(get_ve_iface_for_ip "$container_ip")
    if [ -z "$ve_iface" ]; then
        echo "错误：无法解析容器 $container_ip 对应的 veth 接口" >&2
        exit 1
    fi

    ensif="$iface"
    if [ -z "$ensif" ]; then
        ensif=$(get_default_egress_iface)
    fi
    if [ -z "$ensif" ]; then
        echo "错误：无法检测默认出口网卡，请使用 --iface 指定" >&2
        exit 1
    fi

    if [ -z "$lan_ip" ]; then
        lan_ip=$(get_lan_ipv4 "$ensif" 2>/dev/null || true)
    fi

    tag=$(pf_tag "$machine" "$host_port" "$proto")
    fwd_tag=$(pf_fwd_tag "$machine" "$host_port" "$proto")
    rtn_tag=$(pf_fwd_rtn_tag "$machine" "$host_port" "$proto")
    fwd_in_tag=$(pf_fwd_in_tag "$machine" "$host_port" "$proto")
    out_lo_tag=$(pf_tag_out_lo "$machine" "$host_port" "$proto")
    out_tag=$(pf_tag_out "$machine" "$host_port" "$proto")

    remove_port_forward "$username" "$host_port" "$proto" >/dev/null

    preroute_args=(-t nat -A PREROUTING -i "$ensif" -p "$proto" --dport "$host_port")
    if [ -n "$lan_ip" ]; then
        preroute_args+=(-d "$lan_ip")
    fi
    preroute_args+=(-m comment --comment "$tag" -j DNAT --to-destination "${container_ip}:${container_port}")

    run_root iptables "${preroute_args[@]}"

    # OUTPUT DNAT：本机访问宿主机 LAN IP:host_port 不经过 PREROUTING（与 SSH 端口发布一致）
    run_root iptables -t nat -A OUTPUT -p "$proto" --dport "$host_port" -d 127.0.0.0/8 \
        -m comment --comment "$out_lo_tag" -j DNAT --to-destination "${container_ip}:${container_port}"

    out_args=(-t nat -A OUTPUT -p "$proto" --dport "$host_port")
    if [ -n "$lan_ip" ]; then
        out_args+=(-d "${lan_ip}/32")
    else
        out_args+=(! -d 127.0.0.0/8)
    fi
    out_args+=(-m comment --comment "$out_tag" -j DNAT --to-destination "${container_ip}:${container_port}")
    run_root iptables "${out_args[@]}"

    run_root iptables -t filter -I DOCKER-USER 1 -i "$ensif" -o "$ve_iface" -p "$proto" \
        -d "${container_ip}/32" --dport "$container_port" \
        -m comment --comment "$fwd_in_tag" -j ACCEPT

    run_root iptables -t filter -I DOCKER-USER 1 -o "$ve_iface" -p "$proto" \
        -d "${container_ip}/32" --dport "$container_port" \
        -m comment --comment "$fwd_tag" -j ACCEPT

    run_root iptables -t filter -I DOCKER-USER 1 -i "$ve_iface" -s "${container_ip}/32" -p "$proto" \
        -m conntrack --ctstate RELATED,ESTABLISHED \
        -m comment --comment "$rtn_tag" -j ACCEPT

    echo "端口转发已开启："
    echo "  用户:       ${username} (${machine})"
    echo "  容器 IP:    ${container_ip}"
    echo "  映射:       ${ensif}:${host_port}/${proto} -> ${container_ip}:${container_port}"
    if [ -n "$lan_ip" ]; then
        echo "  局域网访问: ${lan_ip}:${host_port}"
    fi
    echo "  关闭命令:   $0 remove ${username} ${host_port} --proto ${proto}"
}

list_port_forwards() {
    local filter_user=${1:-}
    local machine_prefix=""
    if [ -n "$filter_user" ]; then
        machine_prefix="dev-${filter_user}"
    fi

    echo "=== 端口转发规则（PREROUTING DNAT）==="
    local found=0
    while IFS= read -r rule; do
        [[ "$rule" != *"nspawn-pf:"* ]] && continue
        if [ -n "$machine_prefix" ] && [[ "$rule" != *"nspawn-pf:${machine_prefix}:"* ]]; then
            continue
        fi
        echo "$rule"
        found=1
    done < <(run_root iptables -t nat -S PREROUTING 2>/dev/null || true)

    if [ "$found" -eq 0 ]; then
        echo "（无）"
    fi

    echo ""
    echo "=== OUTPUT DNAT（本机访问）==="
    found=0
    while IFS= read -r rule; do
        [[ "$rule" != *"nspawn-pf-out"* ]] && continue
        if [ -n "$machine_prefix" ] && [[ "$rule" != *"nspawn-pf-out"*"${machine_prefix}:"* ]]; then
            continue
        fi
        echo "$rule"
        found=1
    done < <(run_root iptables -t nat -S OUTPUT 2>/dev/null || true)

    if [ "$found" -eq 0 ]; then
        echo "（无）"
    fi

    echo ""
    echo "=== FORWARD 放行（DOCKER-USER）==="
    found=0
    while IFS= read -r rule; do
        [[ "$rule" != *"nspawn-pf-fwd:"* ]] && continue
        if [ -n "$machine_prefix" ] && [[ "$rule" != *"nspawn-pf-fwd:${machine_prefix}:"* ]]; then
            continue
        fi
        echo "$rule"
        found=1
    done < <(run_root iptables -S DOCKER-USER 2>/dev/null || true)

    if [ "$found" -eq 0 ]; then
        echo "（无）"
    fi
}

# --- main ---
PROTO="tcp"
IFACE=""
LAN_IP=""

cmd=${1:-}
shift || true

case "$cmd" in
    add)
        [ $# -lt 3 ] && { usage; exit 1; }
        USERNAME=$1
        HOST_PORT=$2
        CONTAINER_PORT=$3
        shift 3
        while [ $# -gt 0 ]; do
            case "$1" in
                --proto)
                    PROTO=$2
                    shift 2
                    ;;
                --iface)
                    IFACE=$2
                    shift 2
                    ;;
                --lan-ip)
                    LAN_IP=$2
                    shift 2
                    ;;
                *)
                    echo "未知选项: $1" >&2
                    usage
                    exit 1
                    ;;
            esac
        done
        add_port_forward "$USERNAME" "$HOST_PORT" "$CONTAINER_PORT" "$PROTO" "$IFACE" "$LAN_IP"
        ;;
    remove)
        [ $# -lt 2 ] && { usage; exit 1; }
        USERNAME=$1
        HOST_PORT=$2
        shift 2
        while [ $# -gt 0 ]; do
            case "$1" in
                --proto)
                    PROTO=$2
                    shift 2
                    ;;
                *)
                    echo "未知选项: $1" >&2
                    usage
                    exit 1
                    ;;
            esac
        done
        require_root
        remove_port_forward "$USERNAME" "$HOST_PORT" "$PROTO"
        ;;
    list)
        FILTER_USER=${1:-}
        list_port_forwards "$FILTER_USER"
        ;;
    *)
        usage
        exit 1
        ;;
esac
