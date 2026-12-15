# items/c02-scheduling.yaml lab5
fresh_ns sched-cp
k -n sched-cp apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: cpprobe
spec:
  replicas: 2
  selector:
    matchLabels:
      app: cpprobe
  template:
    metadata:
      labels:
        app: cpprobe
    spec:
      nodeSelector:
        node-role.kubernetes.io/control-plane: ""
      containers:
      - name: web
        image: nginx:1.27-alpine
YAML
