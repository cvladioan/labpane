# items/c02-config.yaml lab8
fresh_ns cfg-imm
k apply -f - <<'YAML'
apiVersion: v1
kind: ConfigMap
metadata:
  name: limits-v1
  namespace: cfg-imm
immutable: true
data:
  MAX_CONN: "100"
YAML
k -n cfg-imm create deployment gateway --image=busybox:1.37 --replicas=1 -- sleep 3600
k -n cfg-imm patch deployment gateway -p '{"spec":{"template":{"spec":{"containers":[{"name":"busybox","envFrom":[{"configMapRef":{"name":"limits-v1"}}]}]}}}}'
wait_rollout cfg-imm deploy/gateway
