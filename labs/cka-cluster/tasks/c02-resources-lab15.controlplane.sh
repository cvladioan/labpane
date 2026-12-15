# items/c02-resources.yaml lab15
rm -f /opt/answers/res-audit.txt
fresh_ns resl15 resl15b
k -n resl15 create serviceaccount auditor
k -n resl15 create quota team-cap --hard=pods=8,requests.cpu=2
k -n resl15b create quota other-cap --hard=pods=4
k -n resl15 create deployment web --image=nginx:1.27-alpine --replicas=3
wait_rollout resl15 deploy/web
wait_for 40 bash -c 'test "$(kubectl -n resl15 get quota team-cap -o jsonpath={.status.used.pods})" = 3'
