# items/c04-services.yaml lab5
fresh_ns svc-l5
k -n svc-l5 create deployment portal --image=nginx:1.27-alpine --replicas=2
k -n svc-l5 expose deployment portal --port=80 --target-port=8081
k -n svc-l5 run client --image=busybox:1.37 --command -- sleep 3600
wait_rollout svc-l5 deploy/portal
wait_pod svc-l5 client
