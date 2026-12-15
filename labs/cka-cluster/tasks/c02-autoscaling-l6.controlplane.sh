# items/c02-autoscaling.yaml l6
rm -f /opt/answers/top-busiest.txt
fresh_ns top-lab
k -n top-lab create deployment idle --image=nginx:1.27-alpine --replicas=2
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: spinner
  namespace: top-lab
spec:
  replicas: 1
  selector:
    matchLabels:
      app: spinner
  template:
    metadata:
      labels:
        app: spinner
    spec:
      containers:
      - name: spin
        image: busybox:1.37
        command: ["sh", "-c", "while true; do :; done"]
        resources:
          requests:
            cpu: 25m
          limits:
            cpu: 50m
YAML
k -n top-lab set resources deploy idle --requests=cpu=25m
wait_rollout top-lab deploy/idle
wait_rollout top-lab deploy/spinner
