# incidents/c01-architecture.yaml k-arch-apiserver-etcd-port
fresh_ns arch-api
k -n arch-api create deployment billing-api --image=nginx:1.27-alpine --replicas=2
wait_rollout arch-api deploy/billing-api
k -n arch-api annotate deployment billing-api ticket=t-7710
cp /etc/kubernetes/manifests/kube-apiserver.yaml /root/arch-apiserver.yaml.orig
sed -i 's#--etcd-servers=https://127.0.0.1:2379#--etcd-servers=https://127.0.0.1:2397#' /etc/kubernetes/manifests/kube-apiserver.yaml
wait_for 90 bash -c '! kubectl --request-timeout=5s get --raw=/readyz >/dev/null 2>&1'
