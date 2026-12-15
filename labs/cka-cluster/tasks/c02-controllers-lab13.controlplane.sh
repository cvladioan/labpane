# items/c02-controllers.yaml lab13
fresh_ns ctl-lab13
k -n ctl-lab13 apply -f - <<'EOF'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: portal
spec:
  replicas: 2
  selector:
    matchLabels:
      app: portal
  template:
    metadata:
      labels:
        app: portal
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
        readinessProbe:
          httpGet:
            path: /ready
            port: 80
          periodSeconds: 5
EOF
