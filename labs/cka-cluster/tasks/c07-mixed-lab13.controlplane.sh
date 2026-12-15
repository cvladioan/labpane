# items/c07-mixed.yaml lab13
fresh_ns mx-svc
k -n mx-svc create deployment web --image=nginx:1.27-alpine --replicas=2 --port=80
wait_rollout mx-svc deploy/web
