# items/c03-helm-kustomize.yaml lab14
fresh_ns kz-fix
rm -rf /root/kustomize/kz-fix
mkdir -p /root/kustomize/kz-fix
cd /root/kustomize/kz-fix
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
cat > kustomization.yaml <<'EOF'
resources:
- deployment.yaml
- service.yaml
namespace: kz-fix
EOF
k apply -k /root/kustomize/kz-fix
wait_rollout kz-fix deploy/web
k -n kz-fix annotate deploy web ticket=t-4410
cat > kustomization.yaml <<'EOF'
resources:
- deployment.yaml
- service.yaml
namespace: kz-fix
labels:
- pairs:
    team: blue
  includeSelectors: true
EOF
