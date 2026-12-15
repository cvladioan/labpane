# items/c06-control-plane.yaml l13
sed -i 's#^\( *- --etcd-servers=https://127\.0\.0\.1:\)2379$#\12389#' /etc/kubernetes/manifests/kube-apiserver.yaml
grep -q 'etcd-servers=https://127.0.0.1:2389' /etc/kubernetes/manifests/kube-apiserver.yaml
