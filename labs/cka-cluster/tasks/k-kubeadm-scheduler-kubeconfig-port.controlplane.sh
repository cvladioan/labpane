# incidents/c03-kubeadm.yaml k-kubeadm-scheduler-kubeconfig-port
fresh_ns c03-ledger
sed -i 's#\(server: https://[^ ]*\):6443#\1:6444#' /etc/kubernetes/scheduler.conf
mv /etc/kubernetes/manifests/kube-scheduler.yaml /root/kube-scheduler.yaml.held
wait_for 45 bash -c '[ -z "$(crictl ps --name kube-scheduler -q)" ]'
mv /root/kube-scheduler.yaml.held /etc/kubernetes/manifests/kube-scheduler.yaml
kubectl -n c03-ledger create deployment ledger --image=nginx:1.27-alpine --replicas=2
kubectl -n c03-ledger annotate deployment ledger labpane/ticket=t-7402
