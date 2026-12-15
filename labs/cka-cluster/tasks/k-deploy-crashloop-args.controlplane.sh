# incidents/c02-deployments.yaml k-deploy-crashloop-args
fresh_ns site
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: docs
  namespace: site
  annotations:
    labpane/original: "yes"
spec:
  replicas: 3
  selector:
    matchLabels:
      app: docs
  template:
    metadata:
      labels:
        app: docs
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
YAML
wait_rollout site deploy/docs
k -n site patch deploy docs --type=json -p '[{"op":"add","path":"/spec/template/spec/containers/0/command","value":["nginx","-c","/etc/nginx/site.conf","-g","daemon off;"]}]'
wait_for 40 k -n site get rs -o name
