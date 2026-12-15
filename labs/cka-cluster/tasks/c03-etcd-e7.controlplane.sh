# items/c03-etcd.yaml e7
rm -f /opt/answers/e7-members.txt /opt/answers/e7-health.txt
cat > /opt/answers/e7-check.sh <<'SCRIPT'
#!/bin/bash
CA=/etc/kubernetes/pki/ca.crt; EP=https://127.0.0.1:2381
FLAGS="--cacert=$CA --cert=/etc/kubernetes/pki/etcd/healthcheck-client.crt --key=/etc/kubernetes/pki/etcd/healthcheck-client.key --endpoints=$EP"
etcdctl member list -w table $FLAGS > /opt/answers/e7-members.txt 2>&1
etcdctl endpoint health $FLAGS > /opt/answers/e7-health.txt 2>&1
SCRIPT
chmod +x /opt/answers/e7-check.sh
