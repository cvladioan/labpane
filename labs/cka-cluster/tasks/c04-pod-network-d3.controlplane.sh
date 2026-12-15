# items/c04-pod-network.yaml d3
mkdir -p /opt/answers /var/lib/labpane-c04
rm -f /opt/answers/c04-xnode.txt
fresh_ns net-xnode
tok=xn-$RANDOM$RANDOM
echo "$tok" > /var/lib/labpane-c04/xnode-token
k -n net-xnode apply -f - <<EOF
apiVersion: v1
kind: Pod
metadata:
  name: xn-web
spec:
  nodeName: cka-worker
  containers:
  - name: web
    image: nginx:1.27-alpine
    command: ["sh", "-c", "echo $tok > /usr/share/nginx/html/index.html; exec nginx -g 'daemon off;'"]
---
apiVersion: v1
kind: Pod
metadata:
  name: xn-client
spec:
  nodeName: cka-control-plane
  tolerations:
  - operator: Exists
  containers:
  - name: c
    image: busybox:1.37
    command: ["sleep", "3600"]
EOF
k -n net-xnode wait --for=condition=Ready pod/xn-web pod/xn-client --timeout=90s
