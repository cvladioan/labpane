# items/c06-control-plane.yaml l10
fresh_ns cp-both
sed -i 's#--leader-elect=true#--leader-elect=maybe#' /etc/kubernetes/manifests/kube-scheduler.yaml /etc/kubernetes/manifests/kube-controller-manager.yaml
wait_for 60 bash -c '! crictl ps --name kube-scheduler -q | grep -q . && ! crictl ps --name kube-controller-manager -q | grep -q .'
k -n cp-both create deployment ledger --image=nginx:1.27-alpine --replicas=2
