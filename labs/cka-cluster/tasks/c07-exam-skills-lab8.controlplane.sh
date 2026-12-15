# items/c07-exam-skills.yaml lab8
rm -f /opt/answers/spd-bundle-ip.txt
fresh_ns spd-bundle
mkdir -p /root/spd-bundle
cat > /root/spd-bundle/app.yaml <<'EOF2'
apiVersion: v1
kind: ConfigMap
metadata:
  name: page
  namespace: spd-old
data:
  index.html: "bundle page ok"
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
  namespace: spd-old
spec:
  replicas: 1
  selector:
    matchLabels: {app: web}
  template:
    metadata:
      labels: {app: web}
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
        volumeMounts:
        - {name: page, mountPath: /usr/share/nginx/html}
      volumes:
      - name: page
        configMap:
          name: page
---
apiVersion: v1
kind: Service
metadata:
  name: web
  namespace: spd-old
spec:
  selector: {app: web}
  ports:
  - port: 80
EOF2
k -n spd-bundle run client --image=busybox:1.37 --command -- sleep 7200
wait_pod spd-bundle client
