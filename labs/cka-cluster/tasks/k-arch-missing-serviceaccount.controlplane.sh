# incidents/c01-architecture.yaml k-arch-missing-serviceaccount
fresh_ns arch-ledger
k -n arch-ledger apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: ledger
  namespace: arch-ledger
  annotations:
    ticket: t-7312
spec:
  replicas: 2
  selector:
    matchLabels:
      app: ledger
  template:
    metadata:
      labels:
        app: ledger
    spec:
      serviceAccountName: ledger-runner
      containers:
      - name: ledger
        image: nginx:1.27-alpine
YAML
wait_for 60 bash -c '[ "$(kubectl -n arch-ledger get rs -o name | wc -l)" -ge 1 ]'
