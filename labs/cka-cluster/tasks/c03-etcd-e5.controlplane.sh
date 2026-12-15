# items/c03-etcd.yaml e5
mkdir -p /opt/backup
rm -r /var/lib/etcd-restore-e5 2>/dev/null || true
fresh_ns e5-orders
k -n e5-orders create configmap kept --from-literal=state=snapshotted
etcdctl snapshot save /opt/backup/e5.db --cacert=/etc/kubernetes/pki/etcd/ca.crt --cert=/etc/kubernetes/pki/etcd/server.crt --key=/etc/kubernetes/pki/etcd/server.key --endpoints=https://127.0.0.1:2379
k -n e5-orders delete configmap kept
k -n e5-orders create configmap lost --from-literal=state=after-snapshot
