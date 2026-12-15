# items/c03-infra.yaml lab9
mkdir -p /opt/answers
rm -f /opt/answers/handler.txt
k delete runtimeclass c03-sandboxed --ignore-not-found
fresh_ns infra-rc
cat <<'EOF' | k apply -f -
apiVersion: node.k8s.io/v1
kind: RuntimeClass
metadata:
  name: c03-sandboxed
handler: gvisor
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: rc-app
  namespace: infra-rc
spec:
  replicas: 2
  selector:
    matchLabels:
      app: rc-app
  template:
    metadata:
      labels:
        app: rc-app
    spec:
      runtimeClassName: c03-sandboxed
      nodeSelector:
        kubernetes.io/hostname: cka-worker
      containers:
      - name: web
        image: nginx:1.27-alpine
EOF
