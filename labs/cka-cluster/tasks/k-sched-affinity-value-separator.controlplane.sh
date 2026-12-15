# incidents/c02-scheduling.yaml k-sched-affinity-value-separator
k label node cka-worker labpane/storage=nvme-1 --overwrite
fresh_ns sched-render
k -n sched-render apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: renderer
  annotations:
    ticket: t-4408
spec:
  replicas: 2
  selector:
    matchLabels:
      app: renderer
  template:
    metadata:
      labels:
        app: renderer
    spec:
      affinity:
        nodeAffinity:
          requiredDuringSchedulingIgnoredDuringExecution:
            nodeSelectorTerms:
            - matchExpressions:
              - key: labpane/storage
                operator: In
                values: ["nvme_1"]
      containers:
      - name: app
        image: nginx:1.27-alpine
YAML
