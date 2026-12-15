# items/c03-etcd.yaml e1
rm -f /opt/backup/e1-first.db /opt/answers/e1-status.txt
fresh_ns e1-ledger
k -n e1-ledger create configmap entry --from-literal=amount=42
