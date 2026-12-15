# items/c02-deployments.yaml l8
fresh_ns mail
k -n mail apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: relay
spec:
  replicas: 2
  strategy:
    type: Recreate
  selector:
    matchLabels:
      app: relay
  template:
    metadata:
      labels:
        app: relay
    spec:
      containers:
        - name: httpd
          image: httpd:2.4-alpine
YAML
k -n mail expose deploy relay --port=80
wait_rollout mail deploy/relay
