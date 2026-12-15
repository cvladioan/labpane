# incidents/c02-config.yaml k-cfg-secret-in-wrong-namespace
fresh_ns cfg-inc-prod cfg-inc-stage
k -n cfg-inc-stage create secret generic queue-auth --from-literal=token=q-7f3a
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: worker
  namespace: cfg-inc-prod
  annotations:
    ticket: t-7421
spec:
  replicas: 1
  selector:
    matchLabels:
      app: worker
  template:
    metadata:
      labels:
        app: worker
    spec:
      containers:
      - name: main
        image: busybox:1.37
        command: ["sleep", "3600"]
        env:
        - name: AUTH
          valueFrom:
            secretKeyRef:
              name: queue-auth
              key: token
YAML
wait_for 60 k -n cfg-inc-prod get pods -o name
