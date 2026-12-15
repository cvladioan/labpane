# items/c03-ha.yaml lab2
mkdir -p /opt/answers
rm -f /opt/answers/scheduler-leader.txt
fresh_ns ha-lead
k -n ha-lead apply -f - <<'YAML'
apiVersion: coordination.k8s.io/v1
kind: Lease
metadata:
  name: billing-leader
spec:
  holderIdentity: billing-old
  leaseDurationSeconds: 30
  leaseTransitions: 1
  acquireTime: "2020-01-01T00:00:00.000000Z"
  renewTime: "2020-01-01T00:00:10.000000Z"
YAML
