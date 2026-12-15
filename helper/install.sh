#!/usr/bin/env bash
# One-time (and after lab changes) setup of real labs for Labpane.
#   sudo ~/labpane/helper/install.sh
# Installs containerlab from its apt repo (Docker is already there, so the
# all-in-one setup script is not used: it would reinstall Docker and edit sshd),
# installs the lab helper as a systemd service, copies the lab templates to
# /opt/labpane/labs and pre-pulls the lab images.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run with sudo"; exit 1; }
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(dirname "$HERE")"

if ! command -v containerlab >/dev/null; then
  echo "== Installing containerlab"
  echo "deb [trusted=yes] https://netdevops.fury.site/apt/ /" > /etc/apt/sources.list.d/netdevops.list
  apt-get update -qq
  apt-get install -y -qq containerlab
fi
containerlab version | grep -i version | head -1 || true

echo "== Group labpane-lab (gid 3100) may use the helper socket"
getent group labpane-lab >/dev/null || groupadd -g 3100 labpane-lab

echo "== Helper and lab templates"
install -d -m 755 /usr/local/lib/labpane /opt/labpane
install -m 755 "$HERE/labpane_helper.py" /usr/local/lib/labpane/labpane_helper.py
rm -rf /opt/labpane/labs.new && cp -r "$REPO/labs" /opt/labpane/labs.new
chown -R root:root /opt/labpane/labs.new
rm -rf /opt/labpane/labs && mv /opt/labpane/labs.new /opt/labpane/labs
install -m 644 "$HERE/labpane-helper.service" /etc/systemd/system/labpane-helper.service
systemctl daemon-reload
systemctl enable --now labpane-helper
systemctl restart labpane-helper

echo "== CKA cluster lab: kind, Kubernetes v1.37 node image, helm, add-on manifests"
KIND_VERSION=v0.33.0
K8S_PATCH=v1.37.4
CACHE=/opt/labpane/cache
install -d -m 755 "$CACHE" "$CACHE/upgrade/$K8S_PATCH"
if ! kind version 2>/dev/null | grep -q "$KIND_VERSION"; then
  curl -fsSLo /usr/local/bin/kind "https://kind.sigs.k8s.io/dl/$KIND_VERSION/kind-linux-amd64"
  chmod 755 /usr/local/bin/kind
fi
kind version
# kind runs systemd and many inotify watchers per node: the Ubuntu defaults are too low for two nodes.
cat > /etc/sysctl.d/99-labpane-kind.conf <<'SYS'
fs.inotify.max_user_watches = 524288
fs.inotify.max_user_instances = 512
SYS
sysctl -q --system
if [ ! -x "$CACHE/helm" ]; then
  HV=$(curl -fsSL https://api.github.com/repos/helm/helm/releases | grep -o '"tag_name": "v3\.[0-9]*\.[0-9]*"' | head -1 | grep -o 'v3[^"]*')
  curl -fsSL "https://get.helm.sh/helm-$HV-linux-amd64.tar.gz" | tar -xz -C /tmp linux-amd64/helm
  install -m 755 /tmp/linux-amd64/helm "$CACHE/helm"
fi
for b in kubeadm kubelet kubectl; do
  [ -x "$CACHE/upgrade/$K8S_PATCH/$b" ] || { curl -fsSLo "$CACHE/upgrade/$K8S_PATCH/$b" "https://dl.k8s.io/release/$K8S_PATCH/bin/linux/amd64/$b"; chmod 755 "$CACHE/upgrade/$K8S_PATCH/$b"; }
done
curl -fsSLo "$CACHE/metrics-server.yaml" https://github.com/kubernetes-sigs/metrics-server/releases/latest/download/components.yaml
curl -fsSLo "$CACHE/gateway-api.yaml" https://github.com/kubernetes-sigs/gateway-api/releases/latest/download/standard-install.yaml
rm -f "$CACHE"/traefik-*.tgz
"$CACHE/helm" pull traefik --repo https://traefik.github.io/charts -d "$CACHE"
TRAEFIK_APP=$("$CACHE/helm" show chart "$(ls "$CACHE"/traefik-*.tgz)" | awk '/^appVersion:/ {print $2}')
{ grep -o 'image: *[^ ]*' "$CACHE/metrics-server.yaml" | awk '{print $2}'; echo "traefik:$TRAEFIK_APP"; } > "$CACHE/addon-images.txt"
docker pull -q kindest/node:v1.37.0
grep -hv '^\s*#' /opt/labpane/labs/cka-cluster/images.txt "$CACHE/addon-images.txt" | grep -v '^\s*$' | while read -r img; do docker pull -q "$img"; done
chmod 755 /opt/labpane/labs/cka-cluster/*.sh

echo "== Pre-pulling lab images"
grep -ho 'image: *[^ ]*' /opt/labpane/labs/*/lab.clab.yml | awk '{print $2}' | sort -u | while read -r img; do
  docker pull -q "$img"
done

sleep 1
systemctl --no-pager --lines=3 status labpane-helper | head -5
ls -l /run/labpane/helper.sock
df -h / | tail -1
echo "Done. Now run: cd $REPO && docker compose up -d"
