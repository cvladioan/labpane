# incidents/c03-upgrade.yaml k-upgrade-kubelet-config-kind
sed -i 's/^kind: KubeletConfiguration$/kind: KubeletConfigurations/' /var/lib/kubelet/config.yaml
systemctl restart kubelet || true
