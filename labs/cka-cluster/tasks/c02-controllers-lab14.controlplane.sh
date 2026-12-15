# items/c02-controllers.yaml lab14
fresh_ns ctl-lab14
k -n ctl-lab14 apply -f - <<'EOF'
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: ledger
spec:
  serviceName: ledgersvc
  replicas: 3
  podManagementPolicy: Parallel
  selector:
    matchLabels:
      app: ledger
  template:
    metadata:
      labels:
        app: ledger
    spec:
      containers:
      - name: main
        image: busybox:1.37
        command: ["sh", "-c", "sleep 3600"]
        volumeMounts:
        - name: data
          mountPath: /data
  volumeClaimTemplates:
  - metadata:
      name: data
    spec:
      accessModes: ["ReadWriteOnce"]
      resources:
        requests:
          storage: 10Mi
EOF
k -n ctl-lab14 rollout status sts/ledger --timeout=100s
