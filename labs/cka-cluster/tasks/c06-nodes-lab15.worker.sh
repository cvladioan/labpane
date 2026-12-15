# items/c06-nodes.yaml lab15
if grep -q '^evictionHard:' /var/lib/kubelet/config.yaml; then
  sed -i '/^evictionHard:/a\  memory.available: "99%"' /var/lib/kubelet/config.yaml
else
  printf 'evictionHard:\n  memory.available: "99%%"\n' >> /var/lib/kubelet/config.yaml
fi
grep -q '99%' /var/lib/kubelet/config.yaml
systemctl restart kubelet
