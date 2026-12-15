# incidents/c06-nodes.yaml k-nodes-bad-sandbox-image
sed -i 's#registry.k8s.io/pause:#registry.invalid/pause:#' /etc/containerd/config.toml
grep -q 'registry.invalid/pause:' /etc/containerd/config.toml
systemctl restart containerd
