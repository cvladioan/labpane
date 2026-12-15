# items/c06-logs.yaml lab3
rm -f /opt/answers/logs-lab3-errors.txt
fresh_ns logs-lab3
k -n logs-lab3 apply -f - <<'EOF'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: checkout
spec:
  replicas: 3
  selector:
    matchLabels: {app: checkout}
  template:
    metadata:
      labels: {app: checkout}
    spec:
      containers:
      - name: app
        image: busybox:1.37
        command: ["sh", "-c"]
        args:
        - |
          for n in 1 2 3; do echo "level=error msg=payment-timeout n=$n"; done
          for n in 1 2 3 4 5 6 7 8 9; do echo "level=info msg=ok n=$n"; done
          echo "level=error msg=declined n=4"
          echo "level=error msg=declined n=5"
          sleep 3600
EOF
wait_rollout logs-lab3 deploy/checkout
