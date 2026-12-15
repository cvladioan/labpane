# items/c03-upgrade.yaml e7
fresh_ns upg-pdb2
k -n upg-pdb2 create deployment cache --image=nginx:1.27-alpine --replicas=4
wait_rollout upg-pdb2 deploy/cache
