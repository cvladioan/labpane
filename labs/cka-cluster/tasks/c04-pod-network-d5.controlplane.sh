# items/c04-pod-network.yaml d5
mkdir -p /opt/answers /var/lib/labpane-c04
rm -f /opt/answers/c04-px.txt
fresh_ns net-proxy
tok=px-$RANDOM$RANDOM
echo "$tok" > /var/lib/labpane-c04/px-token
k -n net-proxy apply -f - <<EOF
apiVersion: v1
kind: Pod
metadata:
  name: px-web
  labels:
    app: px-web
spec:
  nodeName: cka-worker
  containers:
  - name: web
    image: nginx:1.27-alpine
    command: ["sh", "-c", "echo $tok > /usr/share/nginx/html/index.html; exec nginx -g 'daemon off;'"]
---
apiVersion: v1
kind: Service
metadata:
  name: px-svc
spec:
  selector:
    app: px-web
  ports:
  - port: 80
---
apiVersion: v1
kind: Pod
metadata:
  name: px-client
spec:
  nodeName: cka-control-plane
  tolerations:
  - operator: Exists
  containers:
  - name: c
    image: busybox:1.37
    command: ["sleep", "3600"]
EOF
k -n net-proxy wait --for=condition=Ready pod/px-web pod/px-client --timeout=90s
k -n kube-system annotate pod -l k8s-app=kube-proxy labpane-mark=old --overwrite
