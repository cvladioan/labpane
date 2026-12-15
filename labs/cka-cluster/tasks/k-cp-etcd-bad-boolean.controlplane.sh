# incidents/c06-control-plane.yaml k-cp-etcd-bad-boolean
fresh_ns cpi-marker
k annotate ns cpi-marker ticket=t-8802
sed -i 's#^\( *- --client-cert-auth=\)true$#\1flase#' /etc/kubernetes/manifests/etcd.yaml
