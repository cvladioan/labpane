# items/c03-infra.yaml lab10
fresh_ns infra-mp
k -n infra-mp create deployment ticker --image=nginx:1.27-alpine --replicas=2
k -n infra-mp patch deployment ticker -p '{"spec":{"template":{"spec":{"nodeSelector":{"kubernetes.io/hostname":"cka-worker"}}}}}'
wait_for 90 bash -c '[ "$(k get node cka-worker -o jsonpath={.status.allocatable.pods})" = 110 ]'
wait_rollout infra-mp deploy/ticker
