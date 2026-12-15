# incidents/c06-control-plane.yaml k-cp-scheduler-image-typo
fresh_ns cpi-ship
sed -i 's#/kube-scheduler:#/kube-scheduller:#' /etc/kubernetes/manifests/kube-scheduler.yaml
wait_for 60 bash -c '! crictl ps --name kube-scheduler -q | grep -q .'
k -n cpi-ship create deployment parcels --image=nginx:1.27-alpine --replicas=2
k -n cpi-ship annotate deployment parcels ticket=t-7314
