# items/c06-monitoring.yaml lab10
fresh_ns mon-pend
cat <<'EOF2' | kubectl apply -f -
apiVersion: apps/v1
kind: Deployment
metadata:
  name: warehouse
  namespace: mon-pend
  annotations:
    ticket: t-4417
spec:
  replicas: 1
  selector:
    matchLabels:
      app: warehouse
  template:
    metadata:
      labels:
        app: warehouse
    spec:
      containers:
      - name: main
        image: nginx:1.27-alpine
        resources:
          requests:
            memory: 512Gi
EOF2
wait_for 60 bash -c 'kubectl -n mon-pend get events --field-selector reason=FailedScheduling -o name | grep . >/dev/null'
