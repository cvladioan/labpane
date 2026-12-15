# items/c01-kubectl.yaml lab16
fresh_ns kctl-rbac
k -n kctl-rbac create serviceaccount intern
k -n kctl-rbac create deployment reporter --image=nginx:1.27-alpine --replicas=2
wait_rollout kctl-rbac deploy/reporter
