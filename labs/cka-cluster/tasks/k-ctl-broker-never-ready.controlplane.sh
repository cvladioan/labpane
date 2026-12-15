# incidents/c02-controllers.yaml k-ctl-broker-never-ready
fresh_ns ctl-bus
k -n ctl-bus apply -f - <<'EOF2'
apiVersion: v1
kind: Service
metadata:
  name: bus
spec:
  clusterIP: None
  selector:
    app: broker
  ports:
  - port: 80
---
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: broker
  annotations:
    ticket: t-9015
spec:
  serviceName: bus
  replicas: 3
  selector:
    matchLabels:
      app: broker
  template:
    metadata:
      labels:
        app: broker
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
        readinessProbe:
          exec:
            command: ["cat", "/tmp/ready"]
          periodSeconds: 5
EOF2
wait_for 60 kubectl -n ctl-bus get pod broker-0
