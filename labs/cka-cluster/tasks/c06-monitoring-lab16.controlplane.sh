# items/c06-monitoring.yaml lab16
fresh_ns mon-quota
rm -f /opt/answers/mon-quota-reason.txt
k -n mon-quota apply -f - <<'YAML'
apiVersion: v1
kind: ResourceQuota
metadata:
  name: render-quota
spec:
  hard:
    requests.cpu: 500m
    requests.memory: 512Mi
    limits.cpu: "1"
    limits.memory: 1Gi
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: render
spec:
  replicas: 3
  selector:
    matchLabels:
      app: render
  template:
    metadata:
      labels:
        app: render
    spec:
      containers:
      - name: web
        image: nginx:1.27-alpine
        resources:
          requests: {cpu: 300m, memory: 64Mi}
          limits: {cpu: 300m, memory: 128Mi}
YAML
wait_for 60 bash -c 'kubectl -n mon-quota get events --field-selector reason=FailedCreate -o name | grep -q .'
