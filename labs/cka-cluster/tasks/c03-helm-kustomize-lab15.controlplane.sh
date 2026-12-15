# items/c03-helm-kustomize.yaml lab15
fresh_ns kz-render
rm -rf /root/kustomize/kz-render /opt/answers/kz-render.yaml
mkdir -p /root/kustomize/kz-render/base /root/kustomize/kz-render/overlays/staging
cd /root/kustomize/kz-render
cat > base/kustomization.yaml <<'EOF'
resources:
- deployment.yaml
- service.yaml
EOF
cat > base/deployment.yaml <<'EOF'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: site
spec:
  replicas: 1
  selector:
    matchLabels:
      app: site
  template:
    metadata:
      labels:
        app: site
    spec:
      containers:
      - name: web
        image: nginx:1.27-alpine
EOF
cat > base/service.yaml <<'EOF'
apiVersion: v1
kind: Service
metadata:
  name: site
spec:
  selector:
    app: site
  ports:
  - port: 80
EOF
cat > overlays/staging/kustomization.yaml <<'EOF'
resources:
- ../../base
namespace: kz-render
namePrefix: stg-
images:
- name: nginx
  newTag: 1.28-alpine
EOF
