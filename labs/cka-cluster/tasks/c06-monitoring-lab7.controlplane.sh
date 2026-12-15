# items/c06-monitoring.yaml lab7
fresh_ns mon-ev
rm -f /opt/answers/mon-ev-reason.txt /opt/answers/mon-ev-all.txt
cat <<'EOF2' | kubectl apply -f -
apiVersion: apps/v1
kind: Deployment
metadata:
  name: analytics
  namespace: mon-ev
spec:
  replicas: 1
  selector:
    matchLabels:
      app: analytics
  template:
    metadata:
      labels:
        app: analytics
    spec:
      containers:
      - name: main
        image: nginx:1.27-alpine
        resources:
          requests:
            cpu: "1000"
EOF2
wait_for 60 bash -c 'kubectl -n mon-ev get events --field-selector reason=FailedScheduling -o name | grep . >/dev/null'
