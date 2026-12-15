# incidents/c07-mixed.yaml k-mix-cronjob-suspended
fresh_ns mx-inc-cron
k -n mx-inc-cron apply -f - <<'EOF2'
apiVersion: batch/v1
kind: CronJob
metadata:
  name: export
  annotations:
    mx/ticket: t-4410
spec:
  schedule: "* * * * *"
  suspend: true
  jobTemplate:
    spec:
      template:
        spec:
          restartPolicy: Never
          containers:
          - name: main
            image: busybox:1.37
            command: ["sh", "-c", "echo exported"]
EOF2
