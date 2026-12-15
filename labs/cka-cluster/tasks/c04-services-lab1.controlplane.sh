# items/c04-services.yaml lab1
fresh_ns svc-l1
k -n svc-l1 create deployment api --image=registry.k8s.io/e2e-test-images/agnhost:2.53 --replicas=2 -- /agnhost netexec --http-port=8080
k -n svc-l1 run client --image=busybox:1.37 --command -- sleep 3600
wait_rollout svc-l1 deploy/api
wait_pod svc-l1 client
