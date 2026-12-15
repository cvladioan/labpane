# items/c02-scheduling.yaml lab8
fresh_ns sched-spread
k -n sched-spread apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: fleet
spec:
  replicas: 4
  selector:
    matchLabels:
      app: fleet
  template:
    metadata:
      labels:
        app: fleet
    spec:
      nodeSelector:
        kubernetes.io/hostname: cka-worker
      tolerations:
      - key: node-role.kubernetes.io/control-plane
        operator: Exists
        effect: NoSchedule
      containers:
      - name: nginx
        image: nginx:1.27-alpine
YAML
wait_rollout sched-spread deploy/fleet
