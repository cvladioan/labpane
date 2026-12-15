# items/c01-pods.yaml lab15
fresh_ns pods-shift
rm -f /opt/answers/pods-shop.txt
k -n pods-shift apply -f - <<'YAML'
apiVersion: v1
kind: Pod
metadata:
  name: blue
  labels:
    app: shop
    track: stable
  annotations:
    origin: setup
spec:
  containers:
  - name: web
    image: busybox:1.37
    command: ["sh", "-c", "mkdir -p /www; echo blue > /www/index.html; exec httpd -f -p 80 -h /www"]
YAML
k -n pods-shift apply -f - <<'YAML'
apiVersion: v1
kind: Pod
metadata:
  name: green
  labels:
    app: shop
    track: canary
  annotations:
    origin: setup
spec:
  containers:
  - name: web
    image: busybox:1.37
    command: ["sh", "-c", "mkdir -p /www; echo green > /www/index.html; exec httpd -f -p 80 -h /www"]
YAML
k -n pods-shift apply -f - <<'YAML'
apiVersion: v1
kind: Service
metadata:
  name: shop
spec:
  selector:
    app: shop
    track: stable
  ports:
  - port: 80
    targetPort: 80
YAML
wait_pod pods-shift blue
wait_pod pods-shift green
