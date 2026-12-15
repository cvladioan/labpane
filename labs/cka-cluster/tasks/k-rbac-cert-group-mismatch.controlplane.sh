# incidents/c03-rbac.yaml k-rbac-cert-group-mismatch
fresh_ns rbac-i3
rm -rf /opt/answers/rbac-i3
mkdir -p /opt/answers/rbac-i3
k delete csr rbac-i3-kai --ignore-not-found
openssl genrsa -out /opt/answers/rbac-i3/kai.key 2048
openssl req -new -key /opt/answers/rbac-i3/kai.key -out /opt/answers/rbac-i3/kai.csr -subj "/CN=rbac-i3-kai/O=rbac-i3-sre"
cat <<EOF | k apply -f -
apiVersion: certificates.k8s.io/v1
kind: CertificateSigningRequest
metadata:
  name: rbac-i3-kai
spec:
  request: $(base64 -w0 /opt/answers/rbac-i3/kai.csr)
  signerName: kubernetes.io/kube-apiserver-client
  usages: ["client auth"]
  expirationSeconds: 86400
EOF
k certificate approve rbac-i3-kai
wait_for 60 bash -c '[ -n "$(kubectl get csr rbac-i3-kai -o jsonpath={.status.certificate})" ]'
kubectl get csr rbac-i3-kai -o jsonpath='{.status.certificate}' | base64 -d > /opt/answers/rbac-i3/kai.crt
SERVER="$(k config view --minify -o jsonpath='{.clusters[0].cluster.server}')"
k config set-credentials kai --client-certificate=/opt/answers/rbac-i3/kai.crt --client-key=/opt/answers/rbac-i3/kai.key --embed-certs=true --kubeconfig=/opt/answers/rbac-i3/kai.kubeconfig
k config set-cluster cka --server="$SERVER" --certificate-authority=/etc/kubernetes/pki/ca.crt --embed-certs=true --kubeconfig=/opt/answers/rbac-i3/kai.kubeconfig
k config set-context kai@cka --cluster=cka --user=kai --kubeconfig=/opt/answers/rbac-i3/kai.kubeconfig
k config use-context kai@cka --kubeconfig=/opt/answers/rbac-i3/kai.kubeconfig
k -n rbac-i3 create role pod-reader --verb=get,list --resource=pods
k -n rbac-i3 create rolebinding sre-read --role=pod-reader --group=rbac-i3-sres
k -n rbac-i3 run web --image=busybox:1.37 --command -- sleep 3600
