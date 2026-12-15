# items/c07-mixed.yaml lab13
rm -f /opt/answers/mx-port.txt
fresh_ns mx-svc
k -n mx-svc apply -f - <<'EOF2'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
spec:
  replicas: 2
  selector:
    matchLabels: {app: web}
  template:
    metadata:
      labels: {app: web}
    spec:
      containers:
      - name: web
        image: registry.k8s.io/e2e-test-images/agnhost:2.53
        args: ["netexec", "--http-port=8080"]
        ports:
        - {name: http, containerPort: 8080}
EOF2
wait_rollout mx-svc deploy/web
k -n mx-svc run client --image=busybox:1.37 --command -- sleep 7200
wait_pod mx-svc client
