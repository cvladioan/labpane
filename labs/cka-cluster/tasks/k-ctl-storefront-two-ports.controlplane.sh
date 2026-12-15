# incidents/c02-controllers.yaml k-ctl-storefront-two-ports
fresh_ns ctl-shop
k -n ctl-shop apply -f - <<'EOF2'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: storefront
  annotations:
    ticket: t-7731
spec:
  replicas: 2
  selector:
    matchLabels:
      app: storefront
  template:
    metadata:
      labels:
        app: storefront
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
        readinessProbe:
          httpGet:
            path: /
            port: 8080
          periodSeconds: 5
EOF2
k -n ctl-shop create service clusterip storefront --tcp=80:8080
k -n ctl-shop annotate service storefront ticket=t-7731
k -n ctl-shop run client --image=busybox:1.37 --command -- sleep 3600
wait_pod ctl-shop client
