# incidents/c03-infra.yaml k-infra-cgroup-mismatch
sed -i 's/SystemdCgroup = true/SystemdCgroup = false/' /etc/containerd/config.toml
grep -q 'SystemdCgroup = false' /etc/containerd/config.toml
systemctl restart containerd
