# items/c02-deployments.yaml l12
fresh_ns plat
k -n plat create deployment runner --image=nginx:1.27-alpine --replicas=1
wait_rollout plat deploy/runner
k -n plat set image deploy/runner nginx=httpd:2.4-alpine
wait_rollout plat deploy/runner
for v in 2 3 4 5; do
  k -n plat set env deploy/runner REL=$v
  wait_rollout plat deploy/runner
done
