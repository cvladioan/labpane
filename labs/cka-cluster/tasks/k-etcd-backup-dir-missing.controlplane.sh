# incidents/c03-etcd.yaml k-etcd-backup-dir-missing
mkdir -p /opt/scripts /opt/backup
rm -r /opt/backup/nightly 2>/dev/null || true
cat > /opt/scripts/etcd-nightly.sh <<'SCRIPT'
#!/bin/bash
ETCDCTL_API=3 etcdctl snapshot save /opt/backup/nightly/etcd.db \
  --cacert=/etc/kubernetes/pki/etcd/ca.crt \
  --cert=/etc/kubernetes/pki/etcd/server.crt \
  --key=/etc/kubernetes/pki/etcd/server.key \
  --endpoints=https://127.0.0.1:2379
SCRIPT
chmod +x /opt/scripts/etcd-nightly.sh
