# items/c02-controllers.yaml lab5
rm -f /opt/answers/ctl-backup.txt
fresh_ns ctl-lab5
k -n ctl-lab5 create configmap backup-conf --from-literal=target=nightly-vol
k -n ctl-lab5 apply -f - <<'YAML'
apiVersion: batch/v1
kind: CronJob
metadata:
  name: backup
spec:
  schedule: "0 3 * * *"
  suspend: true
  jobTemplate:
    spec:
      template:
        spec:
          restartPolicy: Never
          containers:
          - name: backup
            image: busybox:1.37
            command: ["sh", "-c", "echo backing up $TARGET"]
            env:
            - name: TARGET
              valueFrom:
                configMapKeyRef:
                  name: backup-conf
                  key: target
YAML
