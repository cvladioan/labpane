# incidents/c02-scheduling.yaml k-sched-toleration-effect
k taint node cka-worker dedicated=gpu:NoExecute --overwrite
fresh_ns sched-gpu
k -n sched-gpu apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: trainer
  annotations:
    ticket: t-5120
spec:
  replicas: 2
  selector:
    matchLabels:
      app: trainer
  template:
    metadata:
      labels:
        app: trainer
    spec:
      tolerations:
      - key: dedicated
        operator: Equal
        value: gpu
        effect: NoSchedule
      containers:
      - name: app
        image: nginx:1.27-alpine
YAML
