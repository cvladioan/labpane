# items/c03-rbac.yaml lab9
fresh_ns rbac-l9
k -n rbac-l9 create serviceaccount collector
cat <<'EOF' | k apply -f -
apiVersion: apps/v1
kind: Deployment
metadata:
  name: collector-app
  namespace: rbac-l9
spec:
  replicas: 1
  selector:
    matchLabels:
      app: collector-app
  template:
    metadata:
      labels:
        app: collector-app
    spec:
      serviceAccountName: colector
      containers:
      - name: web
        image: nginx:1.27-alpine
EOF
