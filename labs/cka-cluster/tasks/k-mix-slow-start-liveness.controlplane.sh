# incidents/c07-mixed.yaml k-mix-slow-start-liveness
fresh_ns mx-inc-slow
k apply -f - <<'EOF2'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: slowapp
  namespace: mx-inc-slow
  annotations:
    mx/ticket: t-9003
spec:
  replicas: 1
  selector:
    matchLabels: {app: slowapp}
  template:
    metadata:
      labels: {app: slowapp}
    spec:
      terminationGracePeriodSeconds: 1
      containers:
      - name: app
        image: busybox:1.37
        command: ["sh", "-c", "sleep 15; httpd -f -p 8080"]
        ports:
        - containerPort: 8080
        readinessProbe:
          tcpSocket:
            port: 8080
          periodSeconds: 2
        livenessProbe:
          tcpSocket:
            port: 8080
          periodSeconds: 3
          failureThreshold: 1
EOF2
