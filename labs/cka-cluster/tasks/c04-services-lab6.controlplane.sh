# items/c04-services.yaml lab6
fresh_ns svc-l6
k -n svc-l6 create deployment ring --image=registry.k8s.io/e2e-test-images/agnhost:2.53 --replicas=2 -- /agnhost netexec --http-port=8080
k -n svc-l6 run client --image=busybox:1.37 --command -- sleep 3600
wait_rollout svc-l6 deploy/ring
wait_pod svc-l6 client
