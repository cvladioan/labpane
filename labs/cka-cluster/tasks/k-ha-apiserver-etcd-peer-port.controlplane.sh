# incidents/c03-ha.yaml k-ha-apiserver-etcd-peer-port
fresh_ns ha-ledger
k -n ha-ledger create configmap marker --from-literal=ticket=t-9207
sed -i 's#--etcd-servers=https://127.0.0.1:2379#--etcd-servers=https://127.0.0.1:2380#' /etc/kubernetes/manifests/kube-apiserver.yaml
wait_for 50 bash -c '! kubectl get --raw /readyz >/dev/null 2>&1'
