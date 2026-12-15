# items/c02-controllers.yaml lab8
rm -f /opt/answers/ctl-blocking-pdb.txt
fresh_ns ctl-lab8
k -n ctl-lab8 create deployment cart --image=nginx:1.27-alpine --replicas=3
k -n ctl-lab8 create deployment ledger --image=nginx:1.27-alpine --replicas=2
k -n ctl-lab8 create deployment solo --image=nginx:1.27-alpine --replicas=1
wait_rollout ctl-lab8 deploy/cart
wait_rollout ctl-lab8 deploy/ledger
wait_rollout ctl-lab8 deploy/solo
k -n ctl-lab8 create pdb solo-pdb --selector=app=solo --min-available=1
