# incidents/c03-infra.yaml k-infra-kubelet-dropin-config-path
mkdir -p /etc/systemd/system/kubelet.service.d
printf '[Service]\nEnvironment="KUBELET_CONFIG_ARGS=--config=/var/lib/kubelet/config.yml"\n' > /etc/systemd/system/kubelet.service.d/90-tidy.conf
systemctl daemon-reload
systemctl restart kubelet || true
