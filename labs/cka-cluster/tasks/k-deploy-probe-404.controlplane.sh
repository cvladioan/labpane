# incidents/c02-deployments.yaml k-deploy-probe-404
fresh_ns web
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: portal
  namespace: web
  annotations:
    labpane/original: "yes"
spec:
  replicas: 3
  selector:
    matchLabels:
      app: portal
  template:
    metadata:
      labels:
        app: portal
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
        readinessProbe:
          httpGet:
            path: /
            port: 80
          periodSeconds: 3
YAML
wait_rollout web deploy/portal
k -n web patch deploy portal --type=json -p '[{"op":"replace","path":"/spec/template/spec/containers/0/readinessProbe/httpGet/path","value":"/ready"},{"op":"replace","path":"/spec/template/spec/containers/0/image","value":"nginx:1.28-alpine"}]'
wait_for 40 k -n web get rs -o name
