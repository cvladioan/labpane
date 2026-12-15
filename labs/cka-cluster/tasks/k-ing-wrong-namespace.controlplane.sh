# incidents/c04-ingress.yaml k-ing-wrong-namespace
fresh_ns ing-inc3-fin ing-inc3-web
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
app ing-inc3-fin billing
client ing-inc3-fin
k -n ing-inc3-fin annotate deployment billing ticket=t-3300
k -n ing-inc3-web create ingress billing --class=traefik --rule="billing.example.com/*=billing:80"
