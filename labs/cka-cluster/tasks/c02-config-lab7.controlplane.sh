# items/c02-config.yaml lab7
fresh_ns cfg-stale
k -n cfg-stale create configmap rates --from-literal=TAX=8
k -n cfg-stale create deployment billing --image=busybox:1.37 --replicas=1 -- sleep 3600
k -n cfg-stale patch deployment billing -p '{"spec":{"template":{"spec":{"containers":[{"name":"busybox","envFrom":[{"configMapRef":{"name":"rates"}}]}]}}}}'
wait_rollout cfg-stale deploy/billing
k -n cfg-stale patch configmap rates -p '{"data":{"TAX":"12"}}'
