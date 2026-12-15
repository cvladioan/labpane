# items/c06-monitoring.yaml lab14
fresh_ns mon-hpa
cat <<'EOF2' | kubectl apply -f -
apiVersion: apps/v1
kind: Deployment
metadata:
  name: spin
  namespace: mon-hpa
spec:
  replicas: 1
  selector:
    matchLabels:
      app: spin
  template:
    metadata:
      labels:
        app: spin
    spec:
      terminationGracePeriodSeconds: 3
      containers:
      - name: main
        image: busybox:1.37
        command: ["sh", "-c", "while true; do :; done"]
        resources:
          requests:
            cpu: 100m
          limits:
            cpu: 200m
EOF2
wait_rollout mon-hpa deploy/spin
