# incidents/c03-helm-kustomize.yaml k-kust-namespace-missing
k delete ns inc-kust-billing --ignore-not-found --wait=true
rm -rf /root/kustomize/inc-billing
mkdir -p /root/kustomize/inc-billing
cd /root/kustomize/inc-billing
cat > kustomization.yaml <<'EOF'
resources:
- deployment.yaml
- service.yaml
namespace: inc-kust-billing
EOF
cat > deployment.yaml <<'EOF'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: invoices
spec:
  replicas: 1
  selector:
    matchLabels:
      app: invoices
  template:
    metadata:
      labels:
        app: invoices
    spec:
      containers:
      - name: invoices
        image: nginx:1.27-alpine
EOF
cat > service.yaml <<'EOF'
apiVersion: v1
kind: Service
metadata:
  name: invoices
spec:
  selector:
    app: invoices
  ports:
  - port: 80
EOF
