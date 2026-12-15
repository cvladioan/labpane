# incidents/c03-upgrade.yaml k-upgrade-rollout-cordoned
fresh_ns upg-roll
k -n upg-roll create deployment portal --image=nginx:1.27-alpine --replicas=2
k -n upg-roll annotate deployment portal upg/ticket=r-410
wait_rollout upg-roll deploy/portal
k cordon cka-worker
k -n upg-roll set image deploy/portal nginx=nginx:1.28-alpine
