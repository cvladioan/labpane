# items/c03-rbac.yaml lab8
fresh_ns rbac-l8
rm -rf /opt/answers/rbac-l8
mkdir -p /opt/answers/rbac-l8
k delete csr rbac-l8-priya --ignore-not-found
openssl genrsa -out /opt/answers/rbac-l8/priya.key 2048
openssl req -new -key /opt/answers/rbac-l8/priya.key -out /opt/answers/rbac-l8/priya.csr -subj "/CN=rbac-priya/O=rbac-l8-ops"
cat <<EOF | k apply -f -
apiVersion: certificates.k8s.io/v1
kind: CertificateSigningRequest
metadata:
  name: rbac-l8-priya
spec:
  request: $(base64 -w0 /opt/answers/rbac-l8/priya.csr)
  signerName: kubernetes.io/kube-apiserver-client
  usages: ["client auth"]
  expirationSeconds: 86400
EOF
