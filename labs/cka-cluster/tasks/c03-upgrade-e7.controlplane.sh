# items/c03-upgrade.yaml e7
fresh_ns upg-pdb2
k -n upg-pdb2 create deployment cache --image=nginx:1.27-alpine --replicas=4
k -n upg-pdb2 create deployment search --image=nginx:1.27-alpine --replicas=1
k -n upg-pdb2 create pdb search-pdb --selector=app=search --min-available=1
wait_rollout upg-pdb2 deploy/cache
wait_rollout upg-pdb2 deploy/search
