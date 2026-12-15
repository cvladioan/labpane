# items/c03-upgrade.yaml e9
fresh_ns upg-bare
k -n upg-bare create deployment front --image=nginx:1.27-alpine --replicas=2
k -n upg-bare run scratch --image=busybox:1.37 --command -- sleep 3600
wait_rollout upg-bare deploy/front
wait_pod upg-bare scratch
