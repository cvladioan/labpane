# items/c04-services.yaml lab16
rm -f /opt/answers/svc-l16-job.txt
fresh_ns svc-l16
k -n svc-l16 create deployment quote --image=registry.k8s.io/e2e-test-images/agnhost:2.53 --replicas=2 -- /agnhost netexec --http-port=8080
wait_rollout svc-l16 deploy/quote
