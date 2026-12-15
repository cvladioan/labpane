# items/c02-config.yaml lab6
fresh_ns cfg-fix
k -n cfg-fix create configmap shop-env --from-literal=DB_HOSTNAME=db.internal
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: shop
  namespace: cfg-fix
spec:
  replicas: 1
  selector:
    matchLabels:
      app: shop
  template:
    metadata:
      labels:
        app: shop
    spec:
      containers:
      - name: main
        image: busybox:1.37
        command: ["sleep", "3600"]
        env:
        - name: DB_HOST
          valueFrom:
            configMapKeyRef:
              name: shop-env
              key: DB_HOST
YAML
wait_for 60 k -n cfg-fix get pods -o name
