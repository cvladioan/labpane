# items/c06-nodes.yaml lab7
sed -i 's#kubelet-client-current\.pem#kubelet-client-current.pen#' /etc/kubernetes/kubelet.conf
grep -q 'kubelet-client-current.pen' /etc/kubernetes/kubelet.conf
systemctl restart kubelet || true
