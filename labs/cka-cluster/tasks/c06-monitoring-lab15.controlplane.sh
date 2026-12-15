# items/c06-monitoring.yaml lab15
fresh_ns mon-rbac
rm -f /opt/answers/mon-rbac-top.txt
k -n mon-rbac create serviceaccount capacity-bot
k -n mon-rbac create deployment agent --image=busybox:1.37 --replicas=1 -- sleep 36000
wait_rollout mon-rbac deploy/agent
