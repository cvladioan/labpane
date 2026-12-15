# items/c03-upgrade.yaml e3
fresh_ns upg-cordon
k -n upg-cordon create deployment intake --image=nginx:1.27-alpine --replicas=2
wait_rollout upg-cordon deploy/intake
