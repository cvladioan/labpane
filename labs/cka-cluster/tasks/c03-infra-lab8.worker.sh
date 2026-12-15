# items/c03-infra.yaml lab8
sed -i 's/SystemdCgroup = true/SystemdCgroup = false/' /etc/containerd/config.toml
grep -q 'SystemdCgroup = false' /etc/containerd/config.toml
systemctl restart containerd
