# items/c02-deployments.yaml l13
fresh_ns edge
k -n edge create deployment proxy --image=nginx:1.27-alpine --replicas=3
wait_rollout edge deploy/proxy
k -n edge set image deploy/proxy nginx=nginx:1.28-alpine-slimm
wait_for 30 k -n edge get pods -o name
