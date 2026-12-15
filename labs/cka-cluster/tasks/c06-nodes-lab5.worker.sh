# items/c06-nodes.yaml lab5
echo 'this-line = is = broken' >> /etc/containerd/config.toml
systemctl restart containerd || true
