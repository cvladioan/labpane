# items/c03-ha.yaml lab9
fresh_ns ha-elect
k -n ha-elect apply -f - <<'YAML'
apiVersion: coordination.k8s.io/v1
kind: Lease
metadata:
  name: other-lock
spec:
  holderIdentity: someone-else
  leaseDurationSeconds: 15
YAML
