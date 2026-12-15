# items/c06-network.yaml lab8
fresh_ns nw-dbg
mkdir -p /opt/answers
rm -f /opt/answers/nw-dbg.txt
k -n nw-dbg apply -f - <<'EOF2'
apiVersion: v1
kind: ConfigMap
metadata:
  name: ghost-conf
data:
  default.conf: |
    server { listen 8088; default_type text/plain; location / { return 200 "sunrise-4471\n"; } }
---
apiVersion: v1
kind: Pod
metadata:
  name: ghost
  labels:
    app: ghost
spec:
  containers:
  - name: web
    image: nginx:1.27-alpine
    volumeMounts:
    - name: conf
      mountPath: /etc/nginx/conf.d
  volumes:
  - name: conf
    configMap:
      name: ghost-conf
EOF2
wait_pod nw-dbg ghost
