# items/c03-helm-kustomize.yaml lab13
fresh_ns kz-gen
rm -rf /root/kustomize/kz-gen
mkdir -p /root/kustomize/kz-gen
cd /root/kustomize/kz-gen
printf 'mode=fast\nretries=3\n' > app.properties
cat > kustomization.yaml <<'EOF'
resources:
- deployment.yaml
namespace: kz-gen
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
        volumeMounts:
        - name: settings
          mountPath: /etc/settings
      volumes:
      - name: settings
        configMap:
          name: settings
EOF
k apply -k /root/kustomize/kz-gen
