# incidents/c06-logs.yaml k-logs-apiserver-unknown-flag
sed -i 's#^    - kube-apiserver$#&\n    - --authorization-modes=Node,RBAC#' /etc/kubernetes/manifests/kube-apiserver.yaml
for i in $(seq 1 45); do
  if grep -rqs 'authorization-modes' /var/log/pods/kube-system_kube-apiserver-*/kube-apiserver/ 2>/dev/null; then break; fi
  sleep 1
done
