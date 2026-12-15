# items/c06-nodes.yaml lab2
sed -i 's#--config=/var/lib/kubelet/config.yaml#--config=/var/lib/kubelet/config.yml#' /etc/systemd/system/kubelet.service.d/10-kubeadm.conf
systemctl daemon-reload
systemctl restart kubelet || true
