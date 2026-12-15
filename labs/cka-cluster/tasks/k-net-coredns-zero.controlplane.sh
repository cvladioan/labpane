# incidents/c06-network.yaml k-net-coredns-zero
fresh_ns net-inc2
k -n net-inc2 create deployment ledger --image=nginx:1.27-alpine
k -n net-inc2 expose deployment ledger --port=80
wait_rollout net-inc2 deploy/ledger
k -n net-inc2 run client --image=busybox:1.37 --command -- sleep 7200
wait_pod net-inc2 client
k -n kube-system scale deploy coredns --replicas=0
wait_for 60 bash -c 'test -z "$(kubectl -n kube-system get pods -l k8s-app=kube-dns -o name)"'
