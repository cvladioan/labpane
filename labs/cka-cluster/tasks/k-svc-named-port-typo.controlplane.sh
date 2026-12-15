# incidents/c04-services.yaml k-svc-named-port-typo
fresh_ns svcinc-media
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: media
  namespace: svcinc-media
  annotations:
    ticket: t-7202
spec:
  replicas: 2
  selector:
    matchLabels:
      app: media
  template:
    metadata:
      labels:
        app: media
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
        ports:
        - name: http
          containerPort: 80
---
apiVersion: v1
kind: Service
metadata:
  name: media
  namespace: svcinc-media
spec:
  selector:
    app: media
  ports:
  - port: 80
    targetPort: http-web
YAML
k -n svcinc-media run client --image=busybox:1.37 --command -- sleep 3600
wait_rollout svcinc-media deploy/media
wait_pod svcinc-media client
