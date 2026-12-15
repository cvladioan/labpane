# items/c03-kubeadm.yaml lab12
for t in c03aaa c03bbb; do kubectl -n kube-system delete secret "bootstrap-token-$t" --ignore-not-found; done
kubeadm token create c03aaa.0123456789abcdef --ttl 6h --description c03-stale-token
kubeadm token create c03bbb.0123456789abcdef --ttl 6h --description c03-keep-token
