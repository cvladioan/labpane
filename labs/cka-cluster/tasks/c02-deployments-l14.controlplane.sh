# items/c02-deployments.yaml l14
mkdir -p /opt/answers
rm -f /opt/answers/worker-max-pods.txt
fresh_ns batch
k -n batch create deployment worker --image=httpd:2.4-alpine --replicas=10
wait_rollout batch deploy/worker
