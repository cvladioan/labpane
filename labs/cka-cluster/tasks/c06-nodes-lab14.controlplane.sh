# items/c06-nodes.yaml lab14
fresh_ns billing
k -n billing create deployment ledger --image=nginx:1.27-alpine --replicas=2
wait_rollout billing deploy/ledger
k taint node cka-worker maintenance=nightly:NoExecute
