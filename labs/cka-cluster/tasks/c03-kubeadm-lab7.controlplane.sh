# items/c03-kubeadm.yaml lab7
mkdir -p /opt/answers /root/.cache
rm -f /opt/answers/c03-apiserver-expiry.txt
kubeadm certs check-expiration 2>/dev/null | awk '$1=="apiserver"{printf "%s %s %s %s %s\n",$2,$3,$4,$5,$6}' > /root/.cache/c03-expected-expiry
test -s /root/.cache/c03-expected-expiry
