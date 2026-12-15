# items/c03-security.yaml lab16
mkdir -p /root/sec/pki-audit/etcd /opt/answers /root/.cache
rm -f /opt/answers/sec-all-expiry.txt /opt/answers/sec-soonest.txt /root/.cache/sec-lab16-dates
cd /root/sec/pki-audit
for spec in ca:3650 apiserver:200 apiserver-etcd-client:38 front-proxy-client:120 etcd/server:300 etcd/peer:365; do
  n=${spec%%:*}; d=${spec##*:}
  openssl req -x509 -newkey rsa:2048 -nodes -keyout /tmp/sec16.key -out $n.crt -days $d -subj "/CN=$(basename $n).example.test" 2>/dev/null
  rm -f /tmp/sec16.key
  openssl x509 -in $n.crt -noout -enddate >> /root/.cache/sec-lab16-dates
done
