# items/c06-control-plane.yaml l3
fresh_ns cp-sched
M=/etc/kubernetes/manifests/kube-scheduler.yaml
sed -i 's#^\( *\)- --kubeconfig=/etc/kubernetes/scheduler.conf$#\1- --kubeconfig=/etc/kubernetes/scheduler.confg#' $M
wait_for 60 bash -c '! crictl ps --name kube-scheduler -q | grep -q .'
k -n cp-sched create deployment queue --image=nginx:1.27-alpine --replicas=2
