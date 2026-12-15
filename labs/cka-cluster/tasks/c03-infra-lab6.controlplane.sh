# items/c03-infra.yaml lab6
fresh_ns infra-cr
cat <<EOF | k apply -f -
apiVersion: apps/v1
kind: Deployment
metadata:
  name: probe
  namespace: infra-cr
spec:
  replicas: 3
  selector:
    matchLabels:
      app: probe
  template:
    metadata:
      labels:
        app: probe
    spec:
      nodeSelector:
        kubernetes.io/hostname: cka-worker
      containers:
      - name: meter-agent
        image: busybox:1.37
        command: ["sleep", "3600"]
EOF
wait_rollout infra-cr deploy/probe
