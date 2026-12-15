# items/c06-control-plane.yaml l7
cat > /etc/kubernetes/manifests/cp-beacon.yaml <<'EOT'
apiVersion: v1
kind: Pod
metadata:
  name: cp-beacon
  namespace: cp-probe
spec:
  containers:
  - name: beacon
    imagee: busybox:1.37
    command: ["sleep", "3600"]
EOT
