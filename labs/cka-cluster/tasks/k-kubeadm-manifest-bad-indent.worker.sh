# incidents/c03-kubeadm.yaml k-kubeadm-manifest-bad-indent
cat > /etc/kubernetes/manifests/c03-relay.yaml <<'EOF'
apiVersion: v1
kind: Pod
metadata:
  name: c03-relay
  namespace: default
  labels:
    app: c03-relay
spec:
  restartPolicy: Always
containers:
- name: relay
  image: busybox:1.37
  command: ["sleep", "3600"]
EOF
