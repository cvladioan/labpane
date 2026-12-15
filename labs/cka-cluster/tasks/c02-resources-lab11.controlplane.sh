# items/c02-resources.yaml lab11
mkdir -p /opt/answers
rm -f /opt/answers/res-room.txt
fresh_ns resl11
k -n resl11 create quota pods-cap --hard=pods=10
k -n resl11 create deployment fill --image=nginx:1.27-alpine --replicas=6
wait_rollout resl11 deploy/fill
wait_for 40 bash -c 'test "$(kubectl -n resl11 get quota pods-cap -o jsonpath={.status.used.pods})" = 6'
