# items/c01-pods.yaml lab13
fresh_ns pods-facts
mkdir -p /opt/answers
rm -f /opt/answers/pods-init.txt /opt/answers/pods-main.txt
k apply -f - <<'EOF'
apiVersion: v1
kind: Pod
metadata:
  name: mixed
  namespace: pods-facts
spec:
  initContainers:
  - name: prep
    image: busybox:1.37
    command: ["true"]
  - name: lint
    image: busybox:1.37
    command: ["true"]
  containers:
  - name: main
    image: nginx:1.27-alpine
  - name: audit
    image: busybox:1.37
    command: ["sleep", "3600"]
EOF
wait_pod pods-facts mixed
