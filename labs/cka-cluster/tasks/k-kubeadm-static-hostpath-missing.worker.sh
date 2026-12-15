# incidents/c03-kubeadm.yaml k-kubeadm-static-hostpath-missing
rm -rf /var/lib/c03-spool
cat > /etc/kubernetes/manifests/c03-spool.yaml <<'EOF'
apiVersion: v1
kind: Pod
metadata:
  name: c03-spool
  namespace: default
spec:
  containers:
  - name: spooler
    image: busybox:1.37
    command: ["sleep", "3600"]
    volumeMounts:
    - name: spool
      mountPath: /spool
  volumes:
  - name: spool
    hostPath:
      path: /var/lib/c03-spool
      type: Directory
EOF
