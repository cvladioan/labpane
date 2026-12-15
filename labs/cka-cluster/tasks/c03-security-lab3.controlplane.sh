# items/c03-security.yaml lab3
mkdir -p /root/sec/certs /opt/answers
rm -f /opt/answers/sec-soon.txt
cd /root/sec/certs
for spec in alpha:400 bravo:90 charlie:12; do
  n=${spec%%:*}; d=${spec##*:}
  openssl req -x509 -newkey rsa:2048 -nodes -keyout /tmp/sec-$n.key -out $n.crt -days $d -subj "/CN=$n.example.test" 2>/dev/null
  rm -f /tmp/sec-$n.key
done
