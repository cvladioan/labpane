# items/c06-monitoring.yaml lab4
fresh_ns mon-multi
rm -f /opt/answers/mon-multi-container.txt
cat <<'EOF2' | kubectl apply -f -
apiVersion: apps/v1
kind: Deployment
metadata:
  name: pipeline
  namespace: mon-multi
spec:
  replicas: 1
  selector:
    matchLabels:
      app: pipeline
  template:
    metadata:
      labels:
        app: pipeline
    spec:
      terminationGracePeriodSeconds: 3
      containers:
      - name: gateway
        image: busybox:1.37
        command: ["sh", "-c", "sleep 36000"]
      - name: indexer
        image: busybox:1.37
        command: ["sh", "-c", "while true; do :; done"]
        resources:
          limits:
            cpu: 200m
      - name: exporter
        image: busybox:1.37
        command: ["sh", "-c", "sleep 36000"]
EOF2
wait_rollout mon-multi deploy/pipeline
