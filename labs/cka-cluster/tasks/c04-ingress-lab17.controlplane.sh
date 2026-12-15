# items/c04-ingress.yaml lab17
fresh_ns ing-ready
app() {
  k -n "$1" apply -f - <<MANIFEST
apiVersion: v1
kind: ConfigMap
metadata:
  name: $2
data:
  default.conf: |
    server { listen 80; default_type text/plain; location / { return 200 "$2"; } }
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: $2
spec:
  replicas: 1
  selector:
    matchLabels: {app: $2}
  template:
    metadata:
      labels: {app: $2}
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
        volumeMounts: [{name: conf, mountPath: /etc/nginx/conf.d}]
      volumes: [{name: conf, configMap: {name: $2}}]
---
apiVersion: v1
kind: Service
metadata:
  name: $2
spec:
  selector: {app: $2}
  ports: [{port: ${3:-80}, targetPort: 80}]
MANIFEST
  wait_rollout "$1" deploy/"$2"
}
client() {
  k -n "$1" run client --image=busybox:1.37 --command -- sleep 7200
  wait_pod "$1" client
}
client ing-ready
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: shelf
  namespace: ing-ready
spec:
  replicas: 2
  selector:
    matchLabels:
      app: shelf
  template:
    metadata:
      labels:
        app: shelf
    spec:
      containers:
      - name: web
        image: nginx:1.27-alpine
        readinessProbe:
          httpGet:
            path: /healthz
            port: 80
          periodSeconds: 3
---
apiVersion: v1
kind: Service
metadata:
  name: shelf
  namespace: ing-ready
spec:
  selector:
    app: shelf
  ports:
  - port: 80
    targetPort: 80
---
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: shelf
  namespace: ing-ready
  annotations:
    ticket: t-1717
spec:
  ingressClassName: traefik
  rules:
  - host: shelf.example.com
    http:
      paths:
      - path: /
        pathType: Prefix
        backend:
          service:
            name: shelf
            port:
              number: 80
YAML
sleep 8
