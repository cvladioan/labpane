# incidents/c01-kubectl.yaml k-kctl-selector-immutable
fresh_ns kctl-inc-inv
cat <<'EOF' | k apply -f -
apiVersion: apps/v1
kind: Deployment
metadata:
  name: inventory
  namespace: kctl-inc-inv
spec:
  replicas: 3
  selector:
    matchLabels:
      app: inventory
  template:
    metadata:
      labels:
        app: inventory
    spec:
      containers:
      - name: web
        image: nginx:1.27-alpine
---
apiVersion: v1
kind: Service
metadata:
  name: inventory
  namespace: kctl-inc-inv
spec:
  selector:
    app: inventory
  ports:
  - port: 80
    targetPort: 80
EOF
wait_rollout kctl-inc-inv deploy/inventory
cat > /root/kctl-inventory.yaml <<'EOF'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: inventory
  namespace: kctl-inc-inv
spec:
  replicas: 3
  selector:
    matchLabels:
      app.kubernetes.io/name: inventory
  template:
    metadata:
      labels:
        app.kubernetes.io/name: inventory
    spec:
      containers:
      - name: web
        image: nginx:1.28-alpine
---
apiVersion: v1
kind: Service
metadata:
  name: inventory
  namespace: kctl-inc-inv
spec:
  selector:
    app.kubernetes.io/name: inventory
  ports:
  - port: 80
    targetPort: 80
EOF
k apply -f /root/kctl-inventory.yaml || true
