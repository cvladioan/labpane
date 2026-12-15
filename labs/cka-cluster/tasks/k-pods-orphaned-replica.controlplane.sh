# incidents/c01-pods.yaml k-pods-orphaned-replica
fresh_ns pods-orders
k -n pods-orders create deployment orders --image=nginx:1.27-alpine --replicas=2
k -n pods-orders annotate deployment orders ticket=t-8842
wait_rollout pods-orders deploy/orders
pod=$(kubectl -n pods-orders get pods -o jsonpath='{.items[0].metadata.name}')
k -n pods-orders label pod "$pod" app-
for i in $(seq 30); do
  [ "$(kubectl -n pods-orders get pods --no-headers | wc -l)" -ge 3 ] && break
  sleep 2
done
wait_rollout pods-orders deploy/orders
