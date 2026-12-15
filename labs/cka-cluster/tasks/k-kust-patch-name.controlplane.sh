# incidents/c03-helm-kustomize.yaml k-kust-patch-name
fresh_ns inc-kust-patch
rm -rf /root/kustomize/inc-patch
mkdir -p /root/kustomize/inc-patch/base /root/kustomize/inc-patch/overlay
cd /root/kustomize/inc-patch
cat > base/kustomization.yaml <<'EOF'
resources:
- deployment.yaml
EOF
cat > base/deployment.yaml <<'EOF'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: orders-api
spec:
  replicas: 1
  selector:
    matchLabels:
      app: orders-api
  template:
    metadata:
      labels:
        app: orders-api
    spec:
      containers:
      - name: api
        image: nginx:1.27-alpine
EOF
cat > overlay/kustomization.yaml <<'EOF'
resources:
- ../base
namespace: inc-kust-patch
patches:
- path: scale-patch.yaml
EOF
cat > overlay/scale-patch.yaml <<'EOF'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: orders
spec:
  replicas: 3
EOF
k apply -k base -n inc-kust-patch
wait_rollout inc-kust-patch deploy/orders-api
k -n inc-kust-patch annotate deploy orders-api ticket=t-7001
