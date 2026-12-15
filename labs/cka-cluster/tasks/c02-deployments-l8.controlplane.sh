# items/c02-deployments.yaml l8
fresh_ns mail
k -n mail create deployment relay --image=httpd:2.4-alpine --replicas=2
wait_rollout mail deploy/relay
