# incidents/c04-pod-network.yaml k-net-bind-localhost
fresh_ns net-bind
k -n net-bind apply -f - <<'EOF'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: ledger
  annotations:
    ticket: t-7410
spec:
  replicas: 1
  selector:
    matchLabels:
      app: ledger
  template:
    metadata:
      labels:
        app: ledger
    spec:
      containers:
      - name: ledger
        image: busybox:1.37
        env:
        - name: BIND
          value: 127.0.0.1
        command: ["sh", "-c", "mkdir -p /www; echo ledger-ok > /www/index.html; exec httpd -f -p $BIND:8080 -h /www"]
        ports:
        - containerPort: 8080
---
apiVersion: v1
kind: Service
metadata:
  name: ledger
spec:
  selector:
    app: ledger
  ports:
  - port: 80
    targetPort: 8080
EOF
k -n net-bind run probe --image=busybox:1.37 -- sleep 3600
wait_rollout net-bind deploy/ledger
k -n net-bind wait --for=condition=Ready pod/probe --timeout=90s
