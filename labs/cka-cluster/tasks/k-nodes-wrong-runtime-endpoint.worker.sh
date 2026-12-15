# incidents/c06-nodes.yaml k-nodes-wrong-runtime-endpoint
sed -i 's#\$KUBELET_EXTRA_ARGS#--container-runtime-endpoint=unix:///run/containerd/containerd.sockk $KUBELET_EXTRA_ARGS#' /etc/systemd/system/kubelet.service.d/10-kubeadm.conf
systemctl daemon-reload
systemctl restart kubelet || true
