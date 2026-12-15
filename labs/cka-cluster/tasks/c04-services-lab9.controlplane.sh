# items/c04-services.yaml lab9
fresh_ns svc-l9
k -n svc-l9 create deployment sticky --image=registry.k8s.io/e2e-test-images/agnhost:2.53 --replicas=3 -- /agnhost netexec --http-port=8080
k -n svc-l9 expose deployment sticky --port=80 --target-port=8080
k -n svc-l9 annotate svc sticky ticket=t-9101
k -n svc-l9 run client --image=busybox:1.37 --command -- sleep 3600
wait_rollout svc-l9 deploy/sticky
wait_pod svc-l9 client
