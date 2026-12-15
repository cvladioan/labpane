# items/c06-nodes.yaml lab6
echo 'syntax: [ broken' >> /var/lib/kubelet/config.yaml
systemctl restart kubelet || true
