# items/c02-config.yaml lab15
fresh_ns cfg-setenv
k -n cfg-setenv create configmap rep-cfg --from-literal=LOG_LEVEL=debug --from-literal=REGION=eu
k -n cfg-setenv create secret generic rep-sec --from-literal=TOKEN=t0k-9137
k -n cfg-setenv create deployment reports --image=busybox:1.37 --replicas=1 -- sleep 3600
wait_rollout cfg-setenv deploy/reports
