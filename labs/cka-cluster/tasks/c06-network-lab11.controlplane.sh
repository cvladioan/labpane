# items/c06-network.yaml lab11
fresh_ns nw-img
k -n nw-img create deployment status --image=nginx:1.27-alpne --replicas=2
k -n nw-img expose deployment status --port=80
k -n nw-img run client --image=busybox:1.37 --command -- sleep 7200
wait_pod nw-img client
k -n nw-img wait pod -l app=status --for=condition=PodScheduled --timeout=60s
