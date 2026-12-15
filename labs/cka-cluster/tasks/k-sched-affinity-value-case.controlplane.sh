# incidents/c02-scheduling.yaml k-sched-affinity-value-case
k label node cka-worker labpane/disk=ssd --overwrite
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
              - key: labpane/disk
                operator: In
                values: ["SSD"]
      containers:
      - name: app
        image: nginx:1.27-alpine
YAML
