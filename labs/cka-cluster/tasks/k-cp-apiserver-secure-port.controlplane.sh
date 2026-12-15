# incidents/c06-control-plane.yaml k-cp-apiserver-secure-port
sed -i 's#^\( *- --secure-port=\)6443$#\16444#' /etc/kubernetes/manifests/kube-apiserver.yaml
