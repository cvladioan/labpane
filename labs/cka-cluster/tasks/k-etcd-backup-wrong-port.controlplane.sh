# incidents/c03-etcd.yaml k-etcd-backup-wrong-port
mkdir -p /opt/scripts /opt/backup/weekly
rm -f /opt/backup/weekly/etcd.db
cat > /opt/scripts/etcd-weekly.sh <<'SCRIPT'
#!/bin/bash
ETCDCTL_API=3 etcdctl snapshot save /opt/backup/weekly/etcd.db \
  --cacert=/etc/kubernetes/pki/etcd/ca.crt \
  --cert=/etc/kubernetes/pki/etcd/server.crt \
  --key=/etc/kubernetes/pki/etcd/server.key \
  --endpoints=https://127.0.0.1:2397
SCRIPT
chmod +x /opt/scripts/etcd-weekly.sh
