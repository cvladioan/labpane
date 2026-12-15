# incidents/c02-autoscaling.yaml k-autoscale-duplicate-hpa
fresh_ns as-cart
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: cart
  namespace: as-cart
spec:
  replicas: 3
  selector:
    matchLabels:
      app: cart
  template:
    metadata:
      labels:
        app: cart
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
        resources:
          requests:
            cpu: 100m
YAML
wait_rollout as-cart deploy/cart
k -n as-cart autoscale deployment cart --min=3 --max=8 --cpu-percent=60
k -n as-cart annotate hpa cart ticket=t-3315
k -n as-cart autoscale deployment cart --name=cart-demo --min=2 --max=4 --cpu-percent=30
