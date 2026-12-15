# incidents/c04-pod-network.yaml k-net-hostnet-port-clash
fresh_ns net-relay
k -n net-relay apply -f - <<EOF
apiVersion: apps/v1
kind: Deployment
metadata:
  name: relay
  annotations:
    ticket: t-7410
spec:
  replicas: 2
  selector:
    matchLabels:
      app: relay
  template:
    metadata:
      labels:
        app: relay
    spec:
      hostNetwork: true
      containers:
      - name: relay
        image: busybox:1.37
        command: ["httpd", "-f", "-p", "8123"]
        ports:
        - containerPort: 8123
EOF
wait_for 90 bash -c '[ "$(kubectl -n net-relay get deploy relay -o jsonpath={.status.readyReplicas})" = "1" ]'
