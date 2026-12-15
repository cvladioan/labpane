# items/c03-upgrade.yaml e1
fresh_ns upg-cp
rm -f /opt/answers/upg-plan-cp.txt
k -n upg-cp create deployment keeper --image=nginx:1.27-alpine --replicas=2
wait_rollout upg-cp deploy/keeper
