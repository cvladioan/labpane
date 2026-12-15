# items/c04-services.yaml lab2
fresh_ns svc-l2
k -n svc-l2 create deployment site --image=nginx:1.27-alpine --replicas=2
k -n svc-l2 run client --image=busybox:1.37 --command -- sleep 3600
wait_rollout svc-l2 deploy/site
wait_pod svc-l2 client
