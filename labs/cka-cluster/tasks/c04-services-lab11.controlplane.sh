# items/c04-services.yaml lab11
fresh_ns svc-l11
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: shelf
  namespace: svc-l11
spec:
  replicas: 2
  selector:
    matchLabels:
      app: shelf
  template:
    metadata:
      labels:
        app: shelf
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
        readinessProbe:
          httpGet:
            path: /ready
            port: 80
          periodSeconds: 3
YAML
k -n svc-l11 expose deployment shelf --port=80
k -n svc-l11 annotate svc shelf ticket=t-1111
k -n svc-l11 run client --image=busybox:1.37 --command -- sleep 3600
wait_pod svc-l11 client
