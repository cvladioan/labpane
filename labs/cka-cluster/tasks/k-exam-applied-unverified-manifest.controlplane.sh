# incidents/c07-exam-skills.yaml k-exam-applied-unverified-manifest
fresh_ns exam-app
mkdir -p /root/exam-app
cat > /root/exam-app/app.yaml <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: ledger-web
  namespace: exam-app
  annotations:
    ticket: t-7710
spec:
  replicas: 2
  selector:
    matchLabels:
      app: ledger-web
  template:
    metadata:
      labels:
        app: ledger-web
    spec:
      containers:
      - name: httpd
        image: httpd:2.4-alpine
        ports:
        - containerPort: 80
---
apiVersion: v1
kind: Service
metadata:
  name: ledger-web
  namespace: exam-app
spec:
  selector:
    app: ledger-web
  ports:
  - port: 80
    targetPort: 8080
YAML
k apply -f /root/exam-app/app.yaml
wait_rollout exam-app deploy/ledger-web
k -n exam-app run exam-client --image=busybox:1.37 -- sleep 3600
wait_pod exam-app exam-client
