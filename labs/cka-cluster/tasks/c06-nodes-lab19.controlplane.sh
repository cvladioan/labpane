# items/c06-nodes.yaml lab19
fresh_ns nodes-rep
k taint node cka-worker maint=true:NoSchedule --overwrite
k -n nodes-rep apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: reports
spec:
  replicas: 2
  selector:
    matchLabels:
      app: reports
  template:
    metadata:
      labels:
        app: reports
    spec:
      nodeSelector:
        kubernetes.io/hostname: cka-worker
      containers:
      - name: web
        image: nginx:1.27-alpine
        env:
        - name: DB_PASS
          valueFrom:
            secretKeyRef:
              name: reports-db
              key: password
YAML
