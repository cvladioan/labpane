# items/c03-helm-kustomize.yaml lab11
fresh_ns kz-overlay-prod
rm -rf /root/kustomize/kz-overlay
mkdir -p /root/kustomize/kz-overlay/base /root/kustomize/kz-overlay/overlays/prod
cd /root/kustomize/kz-overlay/base
cat > kustomization.yaml <<'EOF'
resources:
- deployment.yaml
- service.yaml
EOF
cat > deployment.yaml <<'EOF'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api
spec:
  replicas: 1
  selector:
    matchLabels:
      app: api
  template:
    metadata:
      labels:
        app: api
    spec:
      containers:
      - name: api
        image: nginx:1.27-alpine
EOF
cat > service.yaml <<'EOF'
apiVersion: v1
kind: Service
metadata:
  name: api
spec:
  selector:
    app: api
  ports:
  - port: 80
EOF
