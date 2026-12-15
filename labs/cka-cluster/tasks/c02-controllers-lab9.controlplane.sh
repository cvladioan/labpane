# items/c02-controllers.yaml lab9
fresh_ns ctl-lab9
k -n ctl-lab9 create deployment shopfront --image=nginx:1.27-alpine --replicas=2
wait_rollout ctl-lab9 deploy/shopfront
k -n ctl-lab9 create pdb shopfront-pdb --selector=app=shopfront --min-available=2
