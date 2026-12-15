# items/c06-control-plane.yaml l5
rm -f /opt/answers/apiserver-bad-path.txt
sed -i 's#^\( *\)- --tls-private-key-file=/etc/kubernetes/pki/apiserver.key$#\1- --tls-private-key-file=/etc/kubernetes/pki/apiserver.keyy#' /etc/kubernetes/manifests/kube-apiserver.yaml
