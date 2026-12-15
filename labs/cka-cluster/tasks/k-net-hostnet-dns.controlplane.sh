# incidents/c04-pod-network.yaml k-net-hostnet-dns
fresh_ns net-dns
k -n net-dns create deployment store --image=nginx:1.27-alpine
k -n net-dns expose deployment store --port=80
k -n net-dns apply -f - <<EOF
apiVersion: apps/v1
kind: Deployment
metadata:
  name: collector
  annotations:
    ticket: t-7522
spec:
  replicas: 1
  selector:
    matchLabels:
      app: collector
  template:
    metadata:
      labels:
        app: collector
    spec:
      hostNetwork: true
      containers:
      - name: box
        image: busybox:1.37
        command: ["sleep", "3600"]
EOF
wait_rollout net-dns deploy/store
wait_rollout net-dns deploy/collector
