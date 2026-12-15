# incidents/c06-logs.yaml k-logs-shipper-wrong-path
fresh_ns logs-inc1
k -n logs-inc1 apply -f - <<'EOF'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: invoices
  annotations:
    ticket: t-3140
spec:
  replicas: 1
  selector:
    matchLabels: {app: invoices}
  template:
    metadata:
      labels: {app: invoices}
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
            echo "order=$i status=shipped" >> /var/log/invoices/app.log
            sleep 2
          done
        volumeMounts:
        - {name: logs, mountPath: /var/log/invoices}
      - name: shipper
        image: busybox:1.37
        command: ["sh", "-c", "echo shipper reading /var/log/invoice/app.log; tail -n+1 -F /var/log/invoice/app.log"]
        volumeMounts:
        - {name: logs, mountPath: /var/log/invoices}
      volumes:
      - name: logs
        emptyDir: {}
EOF
wait_rollout logs-inc1 deploy/invoices
