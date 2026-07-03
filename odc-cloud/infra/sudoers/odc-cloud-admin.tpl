# Allow the odc-cloud backend service user to run management scripts without a password.
# Deploy: sudo visudo -cf /etc/sudoers.d/odc-cloud-admin
@SERVICE_USER@ ALL=(ALL) NOPASSWD: @MANAGE_USERS_SCRIPT@, @MANAGE_PORT_FORWARD_SCRIPT@, @MANAGE_ODC_ENV_SCRIPT@
