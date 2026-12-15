# incidents/c03-etcd.yaml k-etcd-backup-wrong-ca
mkdir -p /opt/scripts /opt/backup/preupgrade
rm -f /opt/backup/preupgrade/etcd.db
cat > /opt/scripts/etcd-preupgrade.sh <<'SCRIPT'
#!/bin/bash
ETCDCTL_API=3 etcdctl snapshot save /opt/backup/preupgrade/etcd.db \
  --cacert=/etc/kubernetes/pki/ca.crt \
  --cert=/etc/kubernetes/pki/etcd/server.crt \
  --key=/etc/kubernetes/pki/etcd/server.key \
  --endpoints=https://127.0.0.1:2379
SCRIPT
chmod +x /opt/scripts/etcd-preupgrade.sh
