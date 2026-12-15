# items/c02-autoscaling.yaml l17
fresh_ns hpa-shop
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: checkout
  namespace: hpa-shop
spec:
  replicas: 2
  selector:
    matchLabels:
      app: checkout
  template:
    metadata:
      labels:
        app: checkout
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
        env:
        - name: DB_HOST
          valueFrom:
            configMapKeyRef:
              name: checkout-cfg
              key: db_host
        resources:
          requests:
            cpu: 50m
YAML
wait_for 40 bash -c '[ "$(kubectl -n hpa-shop get pods -l app=checkout --no-headers | wc -l)" -ge 2 ]'
