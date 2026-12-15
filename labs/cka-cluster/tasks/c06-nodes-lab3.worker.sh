# items/c06-nodes.yaml lab3
sed -i 's#\(server: https://[^ ]*\):6443#\1:6444#' /etc/kubernetes/kubelet.conf
systemctl restart kubelet
