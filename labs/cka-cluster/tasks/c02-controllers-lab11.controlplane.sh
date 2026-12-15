# items/c02-controllers.yaml lab11
fresh_ns ctl-lab11
k -n ctl-lab11 apply -f - <<'EOF'
apiVersion: batch/v1
kind: Job
metadata:
  name: import
spec:
  backoffLimit: 0
  template:
    spec:
      restartPolicy: Never
      containers:
      - name: import
        image: busybox:1.37
        command: ["sh", "-c", "exit 1"]
EOF
wait_for 60 bash -c '[ "$(kubectl -n ctl-lab11 get job import -o jsonpath={.status.failed})" = 1 ]'
