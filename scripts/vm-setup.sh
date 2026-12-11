#!/usr/bin/env bash
# One-time setup for a fresh Ubuntu 22.04/24.04 VM. Run as root (or with sudo):
#
#   sudo bash vm-setup.sh "<the deploy user's public SSH key>"
#
# What it does: installs Docker + Compose, creates a "deploy" user that CI
# logs in as, turns off SSH password login, and opens only 22/80/443.
# ALSO restrict port 22 to the team's IPs in the cloud provider's firewall
# (guide section 3.1); this script can't do that part.
#
# Read it before running it. Make sure your own SSH key works first, because
# password login is disabled at the end.

set -euo pipefail

DEPLOY_USER="deploy"
DEPLOY_DIR="/opt/secureship"
PUBKEY="${1:?usage: vm-setup.sh \"ssh-ed25519 AAAA... ci-deploy\"}"

echo "==> Installing Docker"
apt-get update -y
apt-get install -y ca-certificates curl gnupg ufw rsync
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc
. /etc/os-release
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" \
  > /etc/apt/sources.list.d/docker.list
apt-get update -y
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
systemctl enable --now docker

echo "==> Creating $DEPLOY_USER user"
id "$DEPLOY_USER" >/dev/null 2>&1 || useradd --create-home --shell /bin/bash "$DEPLOY_USER"
usermod -aG docker "$DEPLOY_USER"
install -d -m 700 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "/home/$DEPLOY_USER/.ssh"
echo "$PUBKEY" > "/home/$DEPLOY_USER/.ssh/authorized_keys"
chown "$DEPLOY_USER:$DEPLOY_USER" "/home/$DEPLOY_USER/.ssh/authorized_keys"
chmod 600 "/home/$DEPLOY_USER/.ssh/authorized_keys"
install -d -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$DEPLOY_DIR" "$DEPLOY_DIR/gateway/certs"

echo "==> Hardening SSH (key-only login, no root login)"
cat > /etc/ssh/sshd_config.d/99-secureship.conf <<'EOF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
EOF
systemctl reload ssh || systemctl reload sshd

echo "==> Host firewall: only 22, 80, 443"
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

cat <<EOF

Done. Next steps:
  1. Copy .env.example to $DEPLOY_DIR/.env and fill in real values (never commit it).
  2. Restrict port 22 to team IPs in the cloud firewall.
  3. Add VM_HOST, VM_USER=$DEPLOY_USER, VM_SSH_KEY, VM_KNOWN_HOSTS to GitHub secrets.

Note: Docker publishes ports by editing iptables directly, so ufw does not
filter published container ports. That is fine here because only nginx
publishes anything, but it is worth one line in the report.
EOF
