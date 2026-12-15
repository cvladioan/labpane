# incidents/c06-monitoring.yaml k-mon-uncapped-spinner
fresh_ns mon-spin
cat <<'EOF2' | kubectl apply -f -
apiVersion: apps/v1
kind: Deployment
metadata:
  name: invoice-sync
  namespace: mon-spin
  annotations:
    ticket: t-7314
spec:
  replicas: 1
  selector:
    matchLabels:
      app: invoice-sync
  template:
    metadata:
      labels:
        app: invoice-sync
    spec:
      terminationGracePeriodSeconds: 3
      containers:
      - name: main
        image: busybox:1.37
        command: ["sh", "-c", "while true; do :; done"]
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: pdf-cache
  namespace: mon-spin
spec:
  replicas: 1
  selector:
    matchLabels:
      app: pdf-cache
  template:
    metadata:
      labels:
        app: pdf-cache
    spec:
      terminationGracePeriodSeconds: 3
      containers:
      - name: main
        image: busybox:1.37
        command: ["sh", "-c", "sleep 36000"]
        resources:
          limits:
            cpu: 100m
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: notify
  namespace: mon-spin
spec:
  replicas: 1
  selector:
    matchLabels:
      app: notify
  template:
    metadata:
      labels:
        app: notify
    spec:
      terminationGracePeriodSeconds: 3
      containers:
      - name: main
        image: busybox:1.37
        command: ["sh", "-c", "sleep 36000"]
EOF2
wait_rollout mon-spin deploy/invoice-sync
wait_rollout mon-spin deploy/pdf-cache
wait_rollout mon-spin deploy/notify
