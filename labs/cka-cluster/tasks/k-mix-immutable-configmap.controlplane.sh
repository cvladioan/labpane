# incidents/c07-mixed.yaml k-mix-immutable-configmap
fresh_ns mx-inc-cfg
k apply -f - <<'EOF2'
apiVersion: v1
kind: ConfigMap
metadata:
  name: web-cfg
  namespace: mx-inc-cfg
immutable: true
data:
  GREETING: hello-old
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: greeter
  namespace: mx-inc-cfg
spec:
  replicas: 1
  selector:
    matchLabels: {app: greeter}
  template:
    metadata:
      labels: {app: greeter}
    spec:
      terminationGracePeriodSeconds: 1
      containers:
      - name: main
        image: busybox:1.37
        command: ["sh", "-c", "echo $GREETING; sleep 3600"]
        env:
        - name: GREETING
          valueFrom:
            configMapKeyRef:
              name: web-cfg
              key: GREETING
EOF2
wait_rollout mx-inc-cfg deploy/greeter
