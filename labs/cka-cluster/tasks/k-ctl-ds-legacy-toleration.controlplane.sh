# incidents/c02-controllers.yaml k-ctl-ds-legacy-toleration
fresh_ns ctl-logs
k -n ctl-logs apply -f - <<'EOF2'
apiVersion: apps/v1
kind: DaemonSet
metadata:
  name: log-shipper
  annotations:
    ticket: t-8841
spec:
  selector:
    matchLabels:
      app: log-shipper
  template:
    metadata:
      labels:
        app: log-shipper
    spec:
      tolerations:
      - key: node-role.kubernetes.io/master
        operator: Exists
        effect: NoSchedule
      containers:
      - name: shipper
        image: busybox:1.37
        command: ["sh", "-c", "sleep 3600"]
EOF2
k -n ctl-logs rollout status ds/log-shipper --timeout=60s
