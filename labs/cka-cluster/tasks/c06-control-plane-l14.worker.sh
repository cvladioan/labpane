# items/c06-control-plane.yaml l14
cat > /etc/kubernetes/manifests/cp-dock.yaml <<'EOT'
apiVersion: v1
kind: Pod
metadata:
  name: cp-dock
  namespace: cp-dock
spec:
  containers:
  - name: dock
    image: busybox:1.37
    command: ["sleep", "3600"]
EOT
grep -q '^staticPodPath: /etc/kubernetes/manifests$' /var/lib/kubelet/config.yaml
sed -i 's#^staticPodPath:.*#staticPodPath: /etc/kubernetes/manifest#' /var/lib/kubelet/config.yaml
systemctl restart kubelet
