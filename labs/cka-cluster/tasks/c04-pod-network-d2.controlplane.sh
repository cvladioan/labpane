# items/c04-pod-network.yaml d2
mkdir -p /opt/answers /var/lib/labpane-c04
rm -f /opt/answers/c04-podips.txt
fresh_ns net-ips
k -n net-ips apply -f - <<EOF
apiVersion: v1
kind: Pod
metadata:
  name: ips-w
  labels:
    app: ips-w
spec:
  nodeName: cka-worker
  containers:
  - name: web
    image: nginx:1.27-alpine
    command: ["sh", "-c", "echo ips-w-ok > /usr/share/nginx/html/index.html; exec nginx -g 'daemon off;'"]
---
apiVersion: v1
kind: Pod
metadata:
  name: ips-cp
spec:
  nodeName: cka-control-plane
  tolerations:
  - operator: Exists
  containers:
  - name: c
    image: busybox:1.37
    command: ["sleep", "3600"]
EOF
k -n net-ips wait --for=condition=Ready pod/ips-w pod/ips-cp --timeout=90s
echo "pod=$(k -n net-ips get pod ips-w -o jsonpath='{.status.podIP}')" > /var/lib/labpane-c04/ips-pod
echo "endpoint=$(k -n net-ips get pod ips-w -o jsonpath='{.status.podIP}')" > /var/lib/labpane-c04/ips-ep
