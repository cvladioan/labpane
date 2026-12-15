# items/c03-kubeadm.yaml lab6
cat > /etc/kubernetes/manifests/c03-ghost-agent.yaml <<'EOF'
apiVersion: v1
kind: Pod
metadata:
  name: c03-ghost-agent
  namespace: default
spec:
  containers:
  - name: ghost
    image: busybox:1.37
    command: ["sleep", "3600"]
EOF
