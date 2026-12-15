# incidents/c04-services.yaml k-svc-selector-too-broad
fresh_ns svcinc-portal
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: portal
  namespace: svcinc-portal
  annotations:
    ticket: t-6120
spec:
  replicas: 2
  selector:
    matchLabels:
      app: portal
  template:
    metadata:
      labels:
        app: portal
        tier: web
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: docs
  namespace: svcinc-portal
  annotations:
    ticket: t-6121
spec:
  replicas: 2
  selector:
    matchLabels:
      app: docs
  template:
    metadata:
      labels:
        app: docs
        tier: web
    spec:
      containers:
      - name: httpd
        image: httpd:2.4-alpine
---
apiVersion: v1
kind: Service
metadata:
  name: portal
  namespace: svcinc-portal
spec:
  selector:
    tier: web
  ports:
  - port: 80
YAML
k -n svcinc-portal run client --image=busybox:1.37 --command -- sleep 3600
wait_rollout svcinc-portal deploy/portal
wait_rollout svcinc-portal deploy/docs
wait_pod svcinc-portal client
