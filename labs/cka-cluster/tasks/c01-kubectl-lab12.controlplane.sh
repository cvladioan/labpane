# items/c01-kubectl.yaml lab12
rm -f /opt/answers/kctl-storage-scoped.txt /opt/answers/kctl-pdb-version.txt
fresh_ns kctl-api
k -n kctl-api create deployment web --image=nginx:1.27-alpine --replicas=3
wait_rollout kctl-api deploy/web
