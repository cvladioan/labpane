# incidents/c03-etcd.yaml k-etcd-pod-and-apiserver-broken
fresh_ns etcdinc-ledger
k -n etcdinc-ledger create configmap ticket --from-literal=id=t-7314
sed -i 's#--trusted-ca-file=/etc/kubernetes/pki/etcd/ca.crt#--trusted-ca-file=/etc/kubernetes/pki/etcd/ca.crtt#' /etc/kubernetes/manifests/etcd.yaml
sed -i 's#--etcd-servers=https://127.0.0.1:2379#--etcd-servers=https://127.0.0.1:2389#' /etc/kubernetes/manifests/kube-apiserver.yaml
sleep 5
