# incidents/c03-upgrade.yaml k-upgrade-stuck-terminating
fresh_ns upg-stuck
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: shipper
  namespace: upg-stuck
  annotations:
    upg/ticket: s-902
spec:
  replicas: 1
  selector:
    matchLabels:
      app: shipper
  template:
    metadata:
      labels:
        app: shipper
    spec:
      terminationGracePeriodSeconds: 3600
      containers:
      - name: shipper
        image: busybox:1.37
        command: ["sleep", "3600"]
YAML
wait_rollout upg-stuck deploy/shipper
OLD=$(k -n upg-stuck get pod -l app=shipper -o jsonpath='{.items[0].metadata.name}')
echo "$OLD" > /tmp/upg-stuck-pod
k -n upg-stuck delete pod "$OLD" --wait=false
wait_for 60 bash -c '[ "$(kubectl -n upg-stuck get deploy shipper -o jsonpath={.status.readyReplicas})" = 1 ]'
