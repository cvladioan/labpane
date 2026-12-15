# items/c06-nodes.yaml lab7
sed -i 's#\$KUBELET_EXTRA_ARGS#--max-pod-count=50 $KUBELET_EXTRA_ARGS#' /etc/systemd/system/kubelet.service.d/10-kubeadm.conf
systemctl daemon-reload
systemctl restart kubelet || true
