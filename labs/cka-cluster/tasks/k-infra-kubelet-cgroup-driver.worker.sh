# incidents/c03-infra.yaml k-infra-kubelet-cgroup-driver
sed -i 's/^cgroupDriver: systemd/cgroupDriver: cgroupfs/' /var/lib/kubelet/config.yaml
grep -q '^cgroupDriver: cgroupfs' /var/lib/kubelet/config.yaml
systemctl restart kubelet || true
