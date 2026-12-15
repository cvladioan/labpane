# incidents/c02-deployments.yaml k-deploy-immutable-selector
mkdir -p /opt/answers
fresh_ns media
k -n media create deployment gallery --image=nginx:1.27-alpine --replicas=2
wait_rollout media deploy/gallery
cat > /opt/answers/gallery-v2.yaml <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: gallery
  namespace: media
spec:
  replicas: 2
  selector:
    matchLabels:
      tier: front
  template:
    metadata:
      labels:
        tier: front
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
YAML
