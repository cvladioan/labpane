# incidents/c07-mixed.yaml k-mix-job-missing-sa
fresh_ns mx-inc-job
k apply -f - <<'EOF2'
apiVersion: batch/v1
kind: Job
metadata:
  name: nightly
  namespace: mx-inc-job
  annotations:
    mx/ticket: t-9001
spec:
  template:
    spec:
      serviceAccountName: cleanup-bot
      restartPolicy: Never
      containers:
      - name: main
        image: busybox:1.37
        command: ["sh", "-c", "echo cleaned"]
EOF2
