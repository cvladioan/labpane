# incidents/c06-nodes.yaml k-nodes-stale-audit-taint
fresh_ns finance
k taint node cka-worker team=audit:NoSchedule
k -n finance create deployment reports --image=nginx:1.27-alpine --replicas=2
k -n finance annotate deployment reports ticket=t-5521
