# items/c03-kubeadm.yaml lab15
cat > /etc/kubernetes/manifests/c03-guard.yaml <<'EOF'
apiVersion: v1
kind: Pod
metadata:
  name: c03-guard
  namespace: c03-probe
spec:
  containers:
  - name: web
    image: nginx:1.27-alpine
    livenessProbe:
      httpGet:
        path: /healthz
        port: 80
      initialDelaySeconds: 2
      periodSeconds: 3
      failureThreshold: 1
EOF
