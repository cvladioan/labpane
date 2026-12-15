# items/c06-control-plane.yaml l6
cat > /etc/kubernetes/manifests/cp-relay.yaml <<'EOT'
apiVersion: v1
kind: Pod
metadata:
  name: cp-relay
  namespace: cp-static
spec:
  containers:
  - name: relay
    image: busybox:1.37x
    command: ["sleep", "3600"]
EOT
