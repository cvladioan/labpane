# incidents/c02-scheduling.yaml k-sched-oversized-request
fresh_ns sched-big
k -n sched-big apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: report-gen
  annotations:
    ticket: t-3310
spec:
  replicas: 2
  selector:
    matchLabels:
      app: report-gen
  template:
    metadata:
      labels:
        app: report-gen
    spec:
      containers:
      - name: app
        image: nginx:1.27-alpine
        resources:
          requests:
            cpu: "300"
            memory: 64Mi
YAML
