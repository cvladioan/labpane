# items/c06-network.yaml lab9
fresh_ns nw-name-a nw-name-b
k -n nw-name-b create deployment data --image=nginx:1.27-alpine
k -n nw-name-b expose deployment data --port=80
wait_rollout nw-name-b deploy/data
k -n nw-name-a create configmap client-cfg --from-literal=BACKEND=http://data
k -n nw-name-a run client --image=busybox:1.37 --command -- sleep 7200
wait_pod nw-name-a client
