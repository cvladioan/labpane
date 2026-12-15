# items/c07-mixed.yaml lab17
fresh_ns mx-ledger
k apply -f - <<'EOF2'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: ledger
  namespace: mx-ledger
spec:
  replicas: 2
  selector:
    matchLabels: {app: ledger}
  template:
    metadata:
      labels: {app: ledger}
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
        env:
        - name: DB_PASS
          valueFrom:
            secretKeyRef:
              name: ledger-db
              key: password
EOF2
wait_for 40 bash -c "kubectl -n mx-ledger get pods -o jsonpath='{.items[*].status.containerStatuses[*].state.waiting.reason}' | grep -q CreateContainerConfigError"
