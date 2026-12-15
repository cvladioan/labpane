# items/c04-ingress.yaml lab8
fresh_ns ing-addpath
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
app ing-addpath web
app ing-addpath admin
app ing-addpath stats 9102
k -n ing-addpath patch svc stats --type=json -p '[{"op":"add","path":"/spec/ports/0/name","value":"prom"}]'
client ing-addpath
k -n ing-addpath create ingress portal --class=traefik --rule="intra.example.com/*=web:80"
k -n ing-addpath annotate ingress portal ticket=t-880
wait_for 60 kubectl -n ing-addpath exec client -- wget -qO- -T 3 --header "Host: intra.example.com" http://traefik.traefik.svc/
