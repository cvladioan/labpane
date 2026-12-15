# items/c03-kubeadm.yaml lab11
mkdir -p /opt/answers /root/.cache
rm -f /opt/answers/c03-cahash.txt
h=$(openssl x509 -pubkey -in /etc/kubernetes/pki/ca.crt | openssl rsa -pubin -outform der 2>/dev/null | openssl dgst -sha256 -hex | sed 's/^.* //')
test -n "$h"
echo "sha256:$h" > /root/.cache/c03-expected-cahash
