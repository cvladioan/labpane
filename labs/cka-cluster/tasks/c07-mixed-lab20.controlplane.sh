# items/c07-mixed.yaml lab20
fresh_ns mx-hpa
k -n mx-hpa create deployment web --image=nginx:1.27-alpine --replicas=2
wait_rollout mx-hpa deploy/web
