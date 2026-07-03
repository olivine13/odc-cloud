# manage-users.sh 加载；修改后仅影响后续 create / 未显式覆盖的默认值

DEBOOTSTRAP_SUITE=jammy
DEBOOTSTRAP_MIRROR=http://archive.ubuntu.com/ubuntu

DEFAULT_PASSWORD=123456
BASE_UID=2001
MAX_MANAGED_UID=2999
SSH_PORT_BASE=20000

QUOTA_SOFT_GB=40
QUOTA_HARD_GB=45

WORKSPACE=/workspace/users
SHARED_TOOLS=/workspace/shared/tools
CHROOT_BASE=/var/lib/machines

SSH_PASSWORD_AUTH=yes
