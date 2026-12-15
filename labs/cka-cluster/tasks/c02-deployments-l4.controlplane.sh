# items/c02-deployments.yaml l4
fresh_ns news
k -n news create deployment site --image=nginx:1.27-alpine --replicas=3
wait_rollout news deploy/site
k -n news set image deploy/site nginx=nginx:1.28-alpne
wait_for 30 k -n news get pods -o name
