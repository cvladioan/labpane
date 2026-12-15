# items/c03-infra.yaml lab5
fresh_ns infra-cr5
cat <<EOF | k apply -f -
apiVersion: apps/v1
kind: Deployment
metadata:
  name: cr-beacon
  namespace: infra-cr5
spec:
  replicas: 1
  selector:
    matchLabels:
      app: cr-beacon
  template:
    metadata:
      labels:
        app: cr-beacon
    spec:
      nodeSelector:
        kubernetes.io/hostname: cka-worker
      containers:
      - name: noise
        image: busybox:1.37
        command: ["sh", "-c", "while true; do echo heartbeat; sleep 5; done"]
      - name: beacon
        image: busybox:1.37
        command: ["sh", "-c", "echo token=c03-7f3k-beacon; sleep 3600"]
EOF
wait_rollout infra-cr5 deploy/cr-beacon
