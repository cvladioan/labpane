# items/c04-services.yaml lab4
fresh_ns svc-l4
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: docs
  namespace: svc-l4
spec:
  replicas: 2
  selector:
    matchLabels:
      app.kubernetes.io/name: docs
  template:
    metadata:
      labels:
        app.kubernetes.io/name: docs
        app.kubernetes.io/part-of: wiki
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
YAML
k -n svc-l4 create service clusterip docs --tcp=80:80
k -n svc-l4 run client --image=busybox:1.37 --command -- sleep 3600
wait_rollout svc-l4 deploy/docs
wait_pod svc-l4 client
