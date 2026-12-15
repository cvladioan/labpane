# incidents/c04-coredns.yaml k-dns-kubelet-cluster-dns
k wait --for=condition=Ready node/cka-worker --timeout=90s
fresh_ns dns-inc-kubelet
k apply -f - <<'EOF'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: scanner
  namespace: dns-inc-kubelet
  annotations:
    ticket: t-8106
spec:
  replicas: 1
  selector:
    matchLabels:
      app: scanner
  template:
    metadata:
      labels:
        app: scanner
    spec:
      nodeSelector:
        kubernetes.io/hostname: cka-worker
      containers:
      - name: scanner
        image: busybox:1.37
        command: ["sleep", "3600"]
EOF
wait_rollout dns-inc-kubelet deploy/scanner
