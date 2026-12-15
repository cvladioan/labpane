# items/c02-deployments.yaml l10
mkdir -p /opt/answers
fresh_ns lib
cat > /opt/answers/inventory.yaml <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: inventory
  namespace: lib
spec:
  replicas: 2
  selector:
    matchLabels:
      app: inventory
  template:
    metadata:
      labels:
        app: inventory-app
    spec:
      containers:
      - name: web
        image: nginx:1.27-alpine
YAML
