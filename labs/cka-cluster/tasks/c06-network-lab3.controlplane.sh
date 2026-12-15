# items/c06-network.yaml lab3
fresh_ns nw-port
k -n nw-port create deployment docs --image=nginx:1.27-alpine --replicas=2
wait_rollout nw-port deploy/docs
k -n nw-port create service clusterip docs --tcp=80:8080
k -n nw-port run client --image=busybox:1.37 --command -- sleep 7200
wait_pod nw-port client
wait_for 30 bash -c 'test -n "$(kubectl -n nw-port get endpointslices -l kubernetes.io/service-name=docs -o jsonpath={.items[*].endpoints[*].addresses[0]})"'
