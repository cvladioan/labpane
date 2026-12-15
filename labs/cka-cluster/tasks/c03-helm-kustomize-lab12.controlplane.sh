# items/c03-helm-kustomize.yaml lab12
fresh_ns kz-patch
rm -rf /root/kustomize/kz-patch
mkdir -p /root/kustomize/kz-patch/base /root/kustomize/kz-patch/overlay
cd /root/kustomize/kz-patch/base
cat > kustomization.yaml <<'EOF'
resources:
- deployment.yaml
EOF
cat > deployment.yaml <<'EOF'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
spec:
  replicas: 1
  selector:
    matchLabels:
      app: web
  template:
    metadata:
      labels:
        app: web
    spec:
      containers:
      - name: web
        image: nginx:1.27-alpine
        env:
        - name: LOG_LEVEL
          value: info
EOF
