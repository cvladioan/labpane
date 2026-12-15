# items/c06-network.yaml lab12
fresh_ns nw-two
k -n nw-two apply -f - <<'EOF2'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: echo
spec:
  replicas: 2
  selector:
    matchLabels: {app: echo}
  template:
    metadata:
      labels: {app: echo}
    spec:
      containers:
      - name: agnhost
        image: registry.k8s.io/e2e-test-images/agnhost:2.53
        args: ["netexec", "--http-port=8080"]
        ports:
        - "containerPort: 8080"
---
apiVersion: v1
kind: Service
metadata:
  name: echo
spec:
  selector:
    app: ech0
  ports:
  - port: 80
    targetPort: 80
EOF2
wait_rollout nw-two deploy/echo
k -n nw-two run client --image=busybox:1.37 --command -- sleep 7200
wait_pod nw-two client
