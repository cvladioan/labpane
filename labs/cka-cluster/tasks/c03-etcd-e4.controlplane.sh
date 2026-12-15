# items/c03-etcd.yaml e4
mkdir -p /opt/backup
rm -r /var/lib/etcd-restore-e4 2>/dev/null || true
etcdctl snapshot save /opt/backup/e4.db --cacert=/etc/kubernetes/pki/etcd/ca.crt --cert=/etc/kubernetes/pki/etcd/server.crt --key=/etc/kubernetes/pki/etcd/server.key --endpoints=https://127.0.0.1:2379
