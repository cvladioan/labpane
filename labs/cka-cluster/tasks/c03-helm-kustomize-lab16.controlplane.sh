# items/c03-helm-kustomize.yaml lab16
fresh_ns kz-json
rm -rf /root/kustomize/kz-json
mkdir -p /root/kustomize/kz-json/base /root/kustomize/kz-json/overlay
cd /root/kustomize/kz-json/base
cat > kustomization.yaml <<'EOF'
resources:
- deployment.yaml
configMapGenerator:
- name: app-cfg
  literals:
  - MODE=basic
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
        env:
        - name: TEAM
          value: core
        envFrom:
        - configMapRef:
            name: app-cfg
EOF
