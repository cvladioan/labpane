# items/c07-exam-skills.yaml lab3
fresh_ns spd-fix
mkdir -p /root/spd-fix
cat > /root/spd-fix/notes.yaml <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: notes
  namespace: spd-fix
spec:
  replica: 2
  selector:
    matchLabels:
      app: notes
  template:
    metadata:
      labels:
        app: notes
    spec:
      containers:
      - name: web
        image: nginx:1.28-alpin
YAML
