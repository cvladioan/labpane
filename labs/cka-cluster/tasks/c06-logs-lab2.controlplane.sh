# items/c06-logs.yaml lab2
rm -f /opt/answers/logs-lab2-host.txt
fresh_ns logs-lab2
k -n logs-lab2 apply -f - <<'EOF'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: ledger-db
spec:
  replicas: 1
  selector:
    matchLabels: {app: ledger-db}
  template:
    metadata:
      labels: {app: ledger-db}
    spec:
      containers:
      - name: db
        image: nginx:1.27-alpine
---
apiVersion: v1
kind: Service
metadata:
  name: ledger-db
spec:
  selector: {app: ledger-db}
  ports:
  - port: 80
---
apiVersion: v1
kind: ConfigMap
metadata:
  name: ledger-cfg
data:
  DB_HOST: db-7f2a.internal
---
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
        env:
        - name: DB_HOST
          valueFrom:
            configMapKeyRef:
              name: ledger-cfg
              key: DB_HOST
        command: ["sh", "-c"]
        args:
        - |
          echo ledger starting
          if ! wget -q -T 3 -O /dev/null "http://$DB_HOST:80/"; then
            echo "FATAL cannot reach database host $DB_HOST port 80" >&2
            exit 1
          fi
          echo ledger connected
          sleep 3600
EOF
wait_rollout logs-lab2 deploy/ledger-db
for i in $(seq 1 60); do
  rc=$(k -n logs-lab2 get pod -l app=ledger -o jsonpath='{.items[0].status.containerStatuses[0].restartCount}' 2>/dev/null || true)
  [ "${rc:-0}" -ge 1 ] && break
  sleep 2
done
