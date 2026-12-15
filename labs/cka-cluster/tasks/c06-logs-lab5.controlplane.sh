# items/c06-logs.yaml lab5
fresh_ns logs-lab5
k -n logs-lab5 apply -f - <<'EOF'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: billing
spec:
  replicas: 1
  selector:
    matchLabels: {app: billing}
  template:
    metadata:
      labels: {app: billing}
    spec:
      containers:
      - name: app
        image: busybox:1.37
        command: ["sh", "-c"]
        args:
        - |
          i=0
          while true; do
            i=$((i+1))
            echo "invoice=$i status=paid" >> /var/log/app/billing.log
            sleep 2
          done
        volumeMounts:
        - {name: logs, mountPath: /var/log/app}
      volumes:
      - name: logs
        emptyDir: {}
EOF
wait_rollout logs-lab5 deploy/billing
