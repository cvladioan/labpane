# incidents/c03-security.yaml k-sec-csr-wrong-signer
rm -rf /root/sec-i1
mkdir -p /root/sec-i1
cd /root/sec-i1
openssl genrsa -out bea.key 2048 2>/dev/null
openssl req -new -key bea.key -out bea.csr -subj "/CN=bea/O=contractors"
k delete csr bea --ignore-not-found
cat <<EOF | k apply -f -
apiVersion: certificates.k8s.io/v1
kind: CertificateSigningRequest
metadata:
  name: bea
spec:
  request: $(base64 -w0 bea.csr)
  signerName: example.com/internal-ca
  usages: ["client auth"]
EOF
k certificate approve bea
