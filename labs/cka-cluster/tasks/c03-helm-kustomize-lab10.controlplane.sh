# items/c03-helm-kustomize.yaml lab10
fresh_ns kz-apply
rm -rf /root/kustomize/kz-apply /opt/answers/kz-apply-name.txt
mkdir -p /root/kustomize/kz-apply
cd /root/kustomize/kz-apply
cat > kustomization.yaml <<'EOF'
resources:
- deployment.yaml
- service.yaml
namespace: kz-apply
namePrefix: dev-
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
EOF
cat > service.yaml <<'EOF'
apiVersion: v1
kind: Service
metadata:
  name: web
spec:
  selector:
    app: web
  ports:
  - port: 80
EOF
