# items/c06-control-plane.yaml l11
fresh_ns cp-sw
mkdir -p /opt/disabled
mv /etc/kubernetes/manifests/kube-scheduler.yaml /opt/disabled/kube-scheduler.yaml
wait_for 60 bash -c '! crictl ps --name kube-scheduler -q | grep -q .'
k -n cp-sw create deployment relay --image=nginx:1.27-alpine --replicas=2
