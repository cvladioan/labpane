# items/c03-ha.yaml lab10
fresh_ns ha-spread
k -n ha-spread apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: gateway
spec:
  replicas: 2
  selector:
    matchLabels:
      app: gateway
  template:
    metadata:
      labels:
        app: gateway
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
YAML
wait_rollout ha-spread deploy/gateway
