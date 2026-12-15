# items/c07-mixed.yaml lab11
fresh_ns mx-kust
rm -rf /opt/mx-kust
mkdir -p /opt/mx-kust/base
cat > /opt/mx-kust/base/deployment.yaml <<'EOF2'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: site
spec:
  replicas: 1
  selector:
    matchLabels: {app: site}
  template:
    metadata:
      labels: {app: site}
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
EOF2
cat > /opt/mx-kust/base/kustomization.yaml <<'EOF2'
resources:
- deployment.yaml
EOF2
