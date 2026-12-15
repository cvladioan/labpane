# items/c06-control-plane.yaml l12
rm -f /opt/answers/etcd-bad-path.txt
sed -i 's#^\( *- --cert-file=/etc/kubernetes/pki/etcd/server\.crt\)$#\1t#' /etc/kubernetes/manifests/etcd.yaml
grep -q 'server.crtt' /etc/kubernetes/manifests/etcd.yaml
