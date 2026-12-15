# items/c02-autoscaling.yaml l5
fresh_ns hpa-floor
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: ledger
  namespace: hpa-floor
spec:
  replicas: 2
  selector:
    matchLabels:
      app: ledger
  template:
    metadata:
      labels:
        app: ledger
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
        resources:
          requests:
            cpu: 100m
YAML
wait_rollout hpa-floor deploy/ledger
k -n hpa-floor autoscale deployment ledger --min=2 --max=10 --cpu-percent=80
k -n hpa-floor annotate hpa ledger ticket=floor-5
