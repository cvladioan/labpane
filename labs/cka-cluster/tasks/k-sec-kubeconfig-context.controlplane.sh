# incidents/c03-security.yaml k-sec-kubeconfig-context
fresh_ns sec-i4
rm -rf /root/sec-i4
mkdir -p /root/sec-i4
cd /root/sec-i4
openssl genrsa -out gina.key 2048 2>/dev/null
openssl req -new -key gina.key -out gina.csr -subj "/CN=gina/O=viewers"
k delete csr gina --ignore-not-found
cat <<EOF | k apply -f -
apiVersion: certificates.k8s.io/v1
kind: CertificateSigningRequest
metadata:
  name: gina
spec:
  request: $(base64 -w0 gina.csr)
  signerName: kubernetes.io/kube-apiserver-client
  usages: ["client auth"]
  expirationSeconds: 86400
EOF
k certificate approve gina
wait_for 30 bash -c '[ -n "$(kubectl get csr gina -o jsonpath={.status.certificate})" ]'
k get csr gina -o jsonpath='{.status.certificate}' | base64 -d > gina.crt
k -n sec-i4 create role pod-lister --verb=list,get --resource=pods
k -n sec-i4 create rolebinding gina-pods --role=pod-lister --user=gina
SERVER=$(k config view --minify -o jsonpath='{.clusters[0].cluster.server}')
k config view --raw --minify -o jsonpath='{.clusters[0].cluster.certificate-authority-data}' | base64 -d > ca.crt
F=/root/sec-i4/gina.kubeconfig
k config set-cluster cka --server=$SERVER --certificate-authority=ca.crt --embed-certs=true --kubeconfig=$F
k config set-cluster cka-old --server=https://127.0.0.1:1 --certificate-authority=ca.crt --embed-certs=true --kubeconfig=$F
k config set-credentials gina --client-certificate=gina.crt --client-key=gina.key --embed-certs=true --kubeconfig=$F
k config set-context gina@cka --cluster=cka --user=gina --namespace=sec-i4 --kubeconfig=$F
k config set-context gina@old --cluster=cka-old --user=gina --namespace=sec-i4 --kubeconfig=$F
k config use-context gina@old --kubeconfig=$F
