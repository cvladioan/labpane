# incidents/c01-pods.yaml k-pods-init-never-ends
fresh_ns pods-ingest
k apply -f - <<'EOF'
apiVersion: v1
kind: Pod
metadata:
  name: ingest
  namespace: pods-ingest
spec:
  initContainers:
  - name: shipper
    image: busybox:1.37
    command: ["sh", "-c", "while true; do echo shipping; sleep 5; done"]
  containers:
  - name: web
    image: nginx:1.27-alpine
EOF
sleep 8
