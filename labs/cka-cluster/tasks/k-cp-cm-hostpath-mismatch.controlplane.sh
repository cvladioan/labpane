# incidents/c06-control-plane.yaml k-cp-cm-hostpath-mismatch
fresh_ns cpi-intake
sed -i 's#^\( *path: /etc/kubernetes/controller-manager\.\)conf$#\1cnf#' /etc/kubernetes/manifests/kube-controller-manager.yaml
wait_for 60 bash -c '! crictl ps --name kube-controller-manager -q | grep -q .'
k -n cpi-intake create deployment intake --image=nginx:1.27-alpine --replicas=2
k -n cpi-intake annotate deployment intake ticket=t-8120
