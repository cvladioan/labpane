# items/c07-mixed.yaml lab3
fresh_ns mx-portal
k apply -f - <<'EOF2'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: portal
  namespace: mx-portal
  annotations:
    mx/ticket: t-7731
spec:
  replicas: 2
  selector:
    matchLabels: {app: portal}
  template:
    metadata:
      labels: {app: portal}
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpne
        ports:
        - containerPort: 80
---
apiVersion: v1
kind: Service
metadata:
  name: portal
  namespace: mx-portal
spec:
  selector: {app: portal}
  ports:
  - port: 80
    targetPort: 8080
---
apiVersion: v1
kind: Pod
metadata:
  name: client
  namespace: mx-portal
spec:
  containers:
  - name: main
    image: busybox:1.37
    command: ["sleep", "3600"]
EOF2
wait_pod mx-portal client
