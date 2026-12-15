# items/c06-logs.yaml lab2
rm -f /opt/answers/logs-lab2-host.txt
fresh_ns logs-lab2
k -n logs-lab2 apply -f - <<'EOF'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: ledger
spec:
  replicas: 1
  selector:
    matchLabels: {app: ledger}
  template:
    metadata:
      labels: {app: ledger}
    spec:
      containers:
      - name: app
        image: busybox:1.37
        command: ["sh", "-c", "echo ledger starting; echo 'FATAL cannot reach database host db-7f2a.internal port 5432' >&2; exit 1"]
EOF
for i in $(seq 1 60); do
  rc=$(k -n logs-lab2 get pod -l app=ledger -o jsonpath='{.items[0].status.containerStatuses[0].restartCount}' 2>/dev/null || true)
  [ "${rc:-0}" -ge 1 ] && break
  sleep 2
done
