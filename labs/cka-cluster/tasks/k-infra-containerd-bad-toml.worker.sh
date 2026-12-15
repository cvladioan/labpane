# incidents/c03-infra.yaml k-infra-containerd-bad-toml
echo 'max_concurrent_downloads = [3' >> /etc/containerd/config.toml
systemctl restart containerd || true
