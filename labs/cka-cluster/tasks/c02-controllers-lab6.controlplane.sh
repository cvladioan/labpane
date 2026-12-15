# items/c02-controllers.yaml lab6
fresh_ns ctl-lab6
k -n ctl-lab6 apply -f - <<'EOF'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: site
spec:
  replicas: 2
  selector:
    matchLabels:
      app: site
  template:
    metadata:
      labels:
        app: site
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
        livenessProbe:
          httpGet:
            path: /
            port: 8081
          periodSeconds: 5
          failureThreshold: 2
EOF
