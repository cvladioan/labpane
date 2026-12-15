# items/c02-config.yaml lab12
fresh_ns cfg-opt
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: beta
  namespace: cfg-opt
spec:
  replicas: 1
  selector:
    matchLabels:
      app: beta
  template:
    metadata:
      labels:
        app: beta
    spec:
      containers:
      - name: main
        image: busybox:1.37
        command: ["sleep", "3600"]
        envFrom:
        - configMapRef:
            name: feature-flags
YAML
wait_for 60 k -n cfg-opt get pods -o name
