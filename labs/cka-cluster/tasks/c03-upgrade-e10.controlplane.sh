# items/c03-upgrade.yaml e10
fresh_ns upg-gate
k -n upg-gate create deployment gate --image=nginx:1.27-alpine --replicas=2
k -n upg-gate annotate deployment gate upg/ticket=g-31
k -n upg-gate create pdb gate-pdb --selector=app=gate --min-available=2
wait_rollout upg-gate deploy/gate
