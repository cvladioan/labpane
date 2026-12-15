# incidents/c07-mixed.yaml k-mix-kubelet-maxpods
fresh_ns mx-inc-pods
wait_for 50 bash -c "[ \"\$(kubectl get node cka-worker -o jsonpath='{.status.allocatable.pods}')\" = 2 ]"
k -n mx-inc-pods create deployment batch --image=nginx:1.27-alpine --replicas=3
k -n mx-inc-pods annotate deployment batch mx/ticket=t-9006
