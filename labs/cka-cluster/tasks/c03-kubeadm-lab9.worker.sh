# items/c03-kubeadm.yaml lab9
mkdir -p /opt/answers /etc/kubernetes/manifests-staging
rm -f /opt/answers/c03-watch-dir.txt /etc/kubernetes/manifests/late-agent.yaml
cat > /etc/kubernetes/manifests-staging/late-agent.yaml <<'EOF'
apiVersion: v1
kind: Pod
metadata:
  name: late-agent
  namespace: c03-late
  labels:
    app: late-agent
spec:
  containers:
  - name: agent
    image: busybox:1.37
    command: ["sleep", "3600"]
EOF
