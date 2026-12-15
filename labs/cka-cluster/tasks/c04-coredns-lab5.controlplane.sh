# items/c04-coredns.yaml lab5
fresh_ns dns-hostnet
k apply -f - <<'EOF'
apiVersion: v1
kind: Pod
metadata:
  name: edge
  namespace: dns-hostnet
spec:
  hostNetwork: true
  containers:
  - name: edge
    image: busybox:1.37
    command: ["sleep", "3600"]
EOF
wait_pod dns-hostnet edge
