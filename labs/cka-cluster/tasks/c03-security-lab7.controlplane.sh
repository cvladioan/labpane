# items/c03-security.yaml lab7
mkdir -p /root/sec/q
cd /root/sec/q
for spec in deploy-bot:deploy-bot:ci temp-admin:temp-admin:system:masters scan-1:scan-1:sec; do
  n=${spec%%:*}; rest=${spec#*:}; cn=${rest%%:*}; org=${rest#*:}
  openssl genrsa -out $n.key 2048 2>/dev/null
  openssl req -new -key $n.key -out $n.csr -subj "/CN=$cn/O=$org"
  k delete csr $n --ignore-not-found
  cat <<EOF | k apply -f -
apiVersion: certificates.k8s.io/v1
kind: CertificateSigningRequest
metadata:
  name: $n
spec:
  request: $(base64 -w0 $n.csr)
  signerName: kubernetes.io/kube-apiserver-client
  usages: ["client auth"]
EOF
done
