# items/c06-monitoring.yaml lab5
fresh_ns mon-raw
rm -f /opt/answers/mon-raw-container.txt /opt/answers/mon-raw-version.txt
cat <<'EOF2' | kubectl apply -f -
apiVersion: apps/v1
kind: Deployment
metadata:
  name: meter
  namespace: mon-raw
spec:
  replicas: 1
  selector:
    matchLabels:
      app: meter
  template:
    metadata:
      labels:
        app: meter
    spec:
      terminationGracePeriodSeconds: 3
      containers:
      - name: cold
        image: busybox:1.37
        command: ["sh", "-c", "sleep 36000"]
      - name: spinner
        image: busybox:1.37
        command: ["sh", "-c", "while true; do :; done"]
        resources:
          limits:
            cpu: 250m
      - name: quiet
        image: busybox:1.37
        command: ["sh", "-c", "sleep 36000"]
EOF2
wait_rollout mon-raw deploy/meter
