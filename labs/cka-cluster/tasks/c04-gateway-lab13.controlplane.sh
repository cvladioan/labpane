# items/c04-gateway.yaml lab13
mkdir -p /opt/answers
rm -f /opt/answers/gw-class.txt /opt/answers/gw-routes.txt
fresh_ns gw-inv
app() { # ns name [port]: nginx app that answers "NAME uri=PATH env=HEADER"
  sed "s/APPNAME/$2/g;s/SVCPORT/${3:-80}/g" <<'MANIFEST' | k -n "$1" apply -f -
apiVersion: v1
kind: ConfigMap
metadata:
  name: APPNAME
data:
  default.conf: |
    server { listen 80; default_type text/plain; location / { return 200 "APPNAME uri=$uri env=$http_x_env"; } }
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: APPNAME
spec:
  replicas: 1
  selector:
    matchLabels: {app: APPNAME}
  template:
    metadata:
      labels: {app: APPNAME}
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
        volumeMounts: [{name: conf, mountPath: /etc/nginx/conf.d}]
      volumes: [{name: conf, configMap: {name: APPNAME}}]
---
apiVersion: v1
kind: Service
metadata:
  name: APPNAME
spec:
  selector: {app: APPNAME}
  ports: [{port: SVCPORT, targetPort: 80}]
MANIFEST
  wait_rollout "$1" deploy/"$2"
}
client() { k -n "$1" run client --image=busybox:1.37 --command -- sleep 7200; wait_pod "$1" client; }
mkgw() { # ns name: Gateway with one HTTP listener on 8000
  k -n "$1" apply -f - <<MANIFEST
apiVersion: gateway.networking.k8s.io/v1
kind: Gateway
metadata:
  name: $2
spec:
  gatewayClassName: traefik
  listeners:
  - name: web
    protocol: HTTP
    port: 8000
MANIFEST
  kubectl -n "$1" wait --for=condition=Programmed gateway/"$2" --timeout=60s
}
mkgw gw-inv edge
for r in zeta alpha mid; do
  k -n gw-inv apply -f - <<MANIFEST
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: $r
spec:
  parentRefs:
  - name: edge
  hostnames: [$r.inv.test]
  rules:
  - backendRefs:
    - name: none
      port: 80
MANIFEST
done
