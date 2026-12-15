# incidents/c03-ha.yaml k-ha-cm-kubeconfig-endpoint
fresh_ns ha-orders
sed -i 's#\(server: https://[^ ]*:\)[0-9]*#\16444#' /etc/kubernetes/controller-manager.conf
mv /etc/kubernetes/manifests/kube-controller-manager.yaml /root/ha-cm-hold.yaml
wait_for 90 bash -c '[ -z "$(crictl ps --name kube-controller-manager -q)" ]'
mv /root/ha-cm-hold.yaml /etc/kubernetes/manifests/kube-controller-manager.yaml
k -n ha-orders create deployment orders --image=nginx:1.27-alpine --replicas=2
k -n ha-orders annotate deployment orders ticket=t-9101
