# incidents/c01-architecture.yaml k-arch-scheduler-bad-flag
fresh_ns arch-ledger
cp /etc/kubernetes/manifests/kube-scheduler.yaml /root/arch-scheduler.yaml.orig
sed -i 's#--kubeconfig=/etc/kubernetes/scheduler.conf#--kubeconfig=/etc/kubernetes/scheduler.conff#' /etc/kubernetes/manifests/kube-scheduler.yaml
wait_for 90 bash -c '[ -z "$(crictl ps --name kube-scheduler -q)" ]'
k -n arch-ledger create deployment ledger --image=nginx:1.27-alpine --replicas=2
k -n arch-ledger annotate deployment ledger ticket=t-7312
