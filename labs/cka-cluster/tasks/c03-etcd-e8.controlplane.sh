# items/c03-etcd.yaml e8
mkdir -p /opt/backup
rm -f /opt/backup/e8.db
rm -r /var/lib/etcd-restore-e8 2>/dev/null || true
fresh_ns e8-ledger
k -n e8-ledger create configmap keep --from-literal=owner=finance
