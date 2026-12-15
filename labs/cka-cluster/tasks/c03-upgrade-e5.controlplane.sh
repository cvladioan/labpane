# items/c03-upgrade.yaml e5
fresh_ns upg-drain
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: orders
  namespace: upg-drain
spec:
  replicas: 3
  selector:
    matchLabels:
      app: orders
  template:
    metadata:
      labels:
        app: orders
    spec:
      containers:
      - name: web
        image: nginx:1.27-alpine
        volumeMounts:
        - name: scratch
          mountPath: /scratch
      volumes:
      - name: scratch
        emptyDir: {}
---
apiVersion: apps/v1
kind: DaemonSet
metadata:
  name: agent
  namespace: upg-drain
spec:
  selector:
    matchLabels:
      app: agent
  template:
    metadata:
      labels:
        app: agent
    spec:
      containers:
      - name: agent
        image: busybox:1.37
        command: ["sleep", "3600"]
YAML
wait_rollout upg-drain deploy/orders
wait_for 60 bash -c '[ "$(kubectl -n upg-drain get ds agent -o jsonpath={.status.numberReady})" = 1 ]'
