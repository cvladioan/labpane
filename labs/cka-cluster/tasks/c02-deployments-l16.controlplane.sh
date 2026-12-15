# items/c02-deployments.yaml l16
fresh_ns canary
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: site-v1
  namespace: canary
spec:
  replicas: 3
  selector:
    matchLabels:
      app: site
      version: v1
  template:
    metadata:
      labels:
        app: site
        version: v1
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: site-v2
  namespace: canary
spec:
  replicas: 1
  selector:
    matchLabels:
      app: site
      version: v2
  template:
    metadata:
      labels:
        app: site
        version: v2
    spec:
      containers:
      - name: httpd
        image: httpd:2.4-alpine
---
apiVersion: v1
kind: Service
metadata:
  name: site
  namespace: canary
spec:
  selector:
    app: site
  ports:
  - port: 80
---
apiVersion: v1
kind: Pod
metadata:
  name: client
  namespace: canary
spec:
  containers:
  - name: c
    image: busybox:1.37
    command: ["sleep", "3600"]
YAML
wait_rollout canary deploy/site-v1
wait_rollout canary deploy/site-v2
wait_pod canary client
