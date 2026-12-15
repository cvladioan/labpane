# items/c03-security.yaml lab5
fresh_ns sec-lab5
rm -rf /root/sec/eli /root/sec/eli.kubeconfig
mkdir -p /root/sec/eli
cd /root/sec/eli
openssl genrsa -out eli.key 2048 2>/dev/null
openssl req -new -key eli.key -out eli.csr -subj "/CN=eli/O=viewers"
k delete csr eli --ignore-not-found
cat <<EOF | k apply -f -
apiVersion: certificates.k8s.io/v1
kind: CertificateSigningRequest
metadata:
  name: eli
spec:
  request: $(base64 -w0 eli.csr)
  signerName: kubernetes.io/kube-apiserver-client
  usages: ["client auth"]
  expirationSeconds: 86400
EOF
k certificate approve eli
wait_for 30 bash -c '[ -n "$(kubectl get csr eli -o jsonpath={.status.certificate})" ]'
k get csr eli -o jsonpath='{.status.certificate}' | base64 -d > eli.crt
k -n sec-lab5 create role pod-lister --verb=list,get --resource=pods
k -n sec-lab5 create rolebinding eli-pods --role=pod-lister --user=eli
