# items/c01-kubectl.yaml lab13
fresh_ns kctl-apply
cat > /root/kctl-broken.yaml <<'EOF'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: ledger
  namespace: kctl-apply
spec:
  replica: 2
  selector:
    matchLabels:
      app: ledger
  template:
    metadata:
      labels:
        app: ledgr
    spec:
      containers:
      - name: web
        image: nginx:1.27-alpine
EOF
