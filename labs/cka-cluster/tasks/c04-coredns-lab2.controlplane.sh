# items/c04-coredns.yaml lab2
fresh_ns dns-headless
k apply -f - <<'EOF'
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: kv
  namespace: dns-headless
spec:
  serviceName: kv-peers
  replicas: 2
  selector:
    matchLabels:
      app: kv
  template:
    metadata:
      labels:
        app: kv
    spec:
      containers:
      - name: web
        image: nginx:1.27-alpine
EOF
k -n dns-headless run probe --image=busybox:1.37 -- sleep 3600
k -n dns-headless rollout status sts/kv --timeout=90s
wait_pod dns-headless probe
