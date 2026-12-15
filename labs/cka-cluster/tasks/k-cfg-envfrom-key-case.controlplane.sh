# incidents/c02-config.yaml k-cfg-envfrom-key-case
fresh_ns cfg-inc-case
k -n cfg-inc-case create configmap notifier-cfg --from-literal=log_level=debug --from-literal=REGION=eu
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: notifier
  namespace: cfg-inc-case
  annotations:
    ticket: t-7710
spec:
  replicas: 1
  selector:
    matchLabels:
      app: notifier
  template:
    metadata:
      labels:
        app: notifier
    spec:
      containers:
      - name: main
        image: busybox:1.37
        command: ["sleep", "3600"]
        envFrom:
        - configMapRef:
            name: notifier-cfg
          prefix: NOTIFY_
YAML
wait_rollout cfg-inc-case deploy/notifier
