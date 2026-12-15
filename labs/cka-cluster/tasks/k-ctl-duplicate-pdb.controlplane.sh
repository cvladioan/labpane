# incidents/c02-controllers.yaml k-ctl-duplicate-pdb
fresh_ns ctl-ledger
k -n ctl-ledger create deployment ledger --image=nginx:1.27-alpine --replicas=2
k -n ctl-ledger annotate deployment ledger ticket=t-3302
wait_rollout ctl-ledger deploy/ledger
k -n ctl-ledger create pdb ledger-pdb --selector=app=ledger --max-unavailable=1
k -n ctl-ledger create pdb legacy-ledger-pdb --selector=app=ledger --min-available=2
