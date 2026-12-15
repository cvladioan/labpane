# items/c03-upgrade.yaml e6
fresh_ns upg-window
rm -f /opt/answers/upg-cordon-taint.txt /opt/answers/upg-pending.txt
k -n upg-window create deployment window --image=nginx:1.27-alpine --replicas=1
wait_rollout upg-window deploy/window
