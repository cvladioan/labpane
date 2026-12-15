# incidents/c03-etcd.yaml k-etcd-restore-path-typo
mkdir -p /opt/backup
fresh_ns etcdinc-restore
k -n etcdinc-restore create configmap ticket --from-literal=id=t-5521
etcdctl snapshot save /opt/backup/rehearsal.db --cacert=/etc/kubernetes/pki/etcd/ca.crt --cert=/etc/kubernetes/pki/etcd/server.crt --key=/etc/kubernetes/pki/etcd/server.key --endpoints=https://127.0.0.1:2379
rm -r /var/lib/etcd-recovered 2>/dev/null || true
etcdutl snapshot restore /opt/backup/rehearsal.db --data-dir /var/lib/etcd-recovered
sed -i 's#^\( *\)path: /var/lib/etcd$#\1path: /var/lib/etcd-recovred#' /etc/kubernetes/manifests/etcd.yaml
grep -q 'etcd-recovred' /etc/kubernetes/manifests/etcd.yaml
sleep 5
