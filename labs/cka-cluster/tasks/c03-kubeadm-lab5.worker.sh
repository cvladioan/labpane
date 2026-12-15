# items/c03-kubeadm.yaml lab5
cat > /etc/kubernetes/manifests/c03-metrics-shim.yaml <<'EOF'
apiVersion: v1
kind: Pod
metadata:
  name: c03-metrics-shim
  namespace: default
  labels:
    app: c03-shim
spec:
  containers:
  - name: shim
    image: nginx:1.27-alpne
EOF
