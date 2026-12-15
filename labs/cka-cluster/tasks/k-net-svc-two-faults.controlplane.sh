# incidents/c04-pod-network.yaml k-net-svc-two-faults
fresh_ns net-stock
k -n net-stock apply -f - <<'EOF'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: stock
  annotations:
    ticket: t-7742
spec:
  replicas: 2
  selector:
    matchLabels:
      app: stock
  template:
    metadata:
      labels:
        app: stock
    spec:
      containers:
      - name: web
        image: registry.k8s.io/e2e-test-images/agnhost:2.53
        args: ["netexec", "--http-port=8080"]
        ports:
        - containerPort: 8080
---
apiVersion: v1
kind: Service
metadata:
  name: stock
  annotations:
    ticket: t-7742
spec:
  selector:
    app: stocks
  ports:
  - port: 80
    targetPort: 80
---
apiVersion: v1
kind: Pod
metadata:
  name: probe
spec:
  nodeName: cka-control-plane
  tolerations:
  - operator: Exists
  containers:
  - name: c
    image: busybox:1.37
    command: ["sleep", "3600"]
EOF
wait_rollout net-stock deploy/stock
k -n net-stock wait --for=condition=Ready pod/probe --timeout=90s
