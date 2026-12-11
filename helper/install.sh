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

echo "== Pre-pulling lab images"
grep -ho 'image: *[^ ]*' /opt/labpane/labs/*/lab.clab.yml | awk '{print $2}' | sort -u | while read -r img; do
  docker pull -q "$img"
done

sleep 1
systemctl --no-pager --lines=3 status labpane-helper | head -5
ls -l /run/labpane/helper.sock
df -h / | tail -1
echo "Done. Now run: cd $REPO && docker compose up -d"
