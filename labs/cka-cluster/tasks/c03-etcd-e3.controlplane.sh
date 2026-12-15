# items/c03-etcd.yaml e3
mkdir -p /opt/backup /opt/answers
rm -rf /opt/answers/e3-valid.txt /opt/backup/rejected /var/lib/etcd-restore-e3
etcdctl snapshot save /opt/backup/e3-tue.db --cacert=/etc/kubernetes/pki/etcd/ca.crt --cert=/etc/kubernetes/pki/etcd/server.crt --key=/etc/kubernetes/pki/etcd/server.key --endpoints=https://127.0.0.1:2379
echo "not a snapshot" > /opt/backup/e3-mon.db
cp /opt/backup/e3-tue.db /opt/backup/e3-wed.db
dd if=/dev/zero of=/opt/backup/e3-wed.db bs=4096 count=2 conv=notrunc
