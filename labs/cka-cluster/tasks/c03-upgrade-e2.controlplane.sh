# items/c03-upgrade.yaml e2
fresh_ns upg-wk
k -n upg-wk create deployment wkload --image=nginx:1.27-alpine --replicas=3
wait_rollout upg-wk deploy/wkload
