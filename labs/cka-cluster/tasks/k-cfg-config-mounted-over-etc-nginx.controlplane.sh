# incidents/c02-config.yaml k-cfg-config-mounted-over-etc-nginx
fresh_ns cfg-inc-mnt
k apply -f - <<'YAML'
apiVersion: v1
kind: ConfigMap
metadata:
  name: edge-conf
  namespace: cfg-inc-mnt
data:
  default.conf: |
    server {
      listen 8080;
      location / {
        return 200 "edge-ok";
      }
    }
YAML
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: edge
  namespace: cfg-inc-mnt
  annotations:
    ticket: t-9102
spec:
  replicas: 1
  selector:
    matchLabels:
      app: edge
  template:
    metadata:
      labels:
        app: edge
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
        volumeMounts:
        - name: conf
          mountPath: /etc/nginx
      volumes:
      - name: conf
        configMap:
          name: edge-conf
YAML
wait_for 60 k -n cfg-inc-mnt get pods -o name
