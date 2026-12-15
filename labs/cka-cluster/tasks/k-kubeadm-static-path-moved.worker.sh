# incidents/c03-kubeadm.yaml k-kubeadm-static-path-moved
cat > /etc/kubernetes/manifests/c03-edge-log.yaml <<'EOF'
apiVersion: v1
kind: Pod
metadata:
  name: c03-edge-log
  namespace: default
spec:
  containers:
  - name: shipper
    image: busybox:1.37
    command: ["sleep", "3600"]
EOF
sed -i 's#^staticPodPath:.*#staticPodPath: /etc/kubernetes/static-pods#' /var/lib/kubelet/config.yaml
systemctl restart kubelet
