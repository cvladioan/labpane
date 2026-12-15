# items/c02-deployments.yaml l11
fresh_ns jobs
k -n jobs create deployment render --image=httpd:2.4-alpine --replicas=2
wait_rollout jobs deploy/render
