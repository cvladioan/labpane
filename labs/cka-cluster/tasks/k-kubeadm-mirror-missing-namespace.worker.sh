# incidents/c03-kubeadm.yaml k-kubeadm-mirror-missing-namespace
cat > /etc/kubernetes/manifests/c03-agent.yaml <<'EOF'
apiVersion: v1
kind: Pod
metadata:
  name: audit-agent
  namespace: c03-agents
spec:
  containers:
  - name: agent
    image: busybox:1.37
    command: ["sleep", "3600"]
EOF
