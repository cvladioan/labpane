# items/c06-network.yaml lab7
fresh_ns nw-find
mkdir -p /opt/answers
rm -f /opt/answers/nw-find.txt
for a in billing shipping; do
  k -n nw-find create deployment $a --image=nginx:1.27-alpine
  k -n nw-find expose deployment $a --port=80
done
k -n nw-find create deployment order --image=nginx:1.27-alpine
k -n nw-find create service clusterip orders --tcp=80:80
wait_rollout nw-find deploy/billing
wait_rollout nw-find deploy/shipping
wait_rollout nw-find deploy/order
k -n nw-find run tester --image=busybox:1.37 --command -- sleep 7200
wait_pod nw-find tester
