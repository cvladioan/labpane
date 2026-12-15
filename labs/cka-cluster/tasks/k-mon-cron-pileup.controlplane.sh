# incidents/c06-monitoring.yaml k-mon-cron-pileup
fresh_ns mon-cron
a=$(kubectl get node cka-worker -o jsonpath='{.status.allocatable.cpu}')
case "$a" in *m) am=${a%m};; *) am=$((a*1000));; esac
q=$(kubectl describe node cka-worker | awk '/^  cpu /{print $2}')
case "$q" in *m) qm=${q%m};; *) qm=$((q*1000));; esac
m=$((am-qm))
[ "$m" -ge 600 ] || { echo "not enough free CPU on cka-worker"; exit 1; }
r=$((m*30/100)); [ "$r" -ge 100 ] || r=100
b=$((m*45/100))
cat <<EOF2 | kubectl apply -f -
apiVersion: batch/v1
kind: CronJob
metadata:
  name: reconcile
  namespace: mon-cron
  annotations:
    ticket: t-8820
spec:
  schedule: "* * * * *"
  concurrencyPolicy: Allow
  jobTemplate:
    spec:
      template:
        spec:
          terminationGracePeriodSeconds: 3
          restartPolicy: Never
          containers:
          - name: main
            image: busybox:1.37
            command: ["sh", "-c", "sleep 36000"]
            resources:
              requests:
                cpu: ${r}m
              limits:
                cpu: ${r}m
---
apiVersion: batch/v1
kind: CronJob
metadata:
  name: digest
  namespace: mon-cron
spec:
  schedule: "17 3 * * *"
  jobTemplate:
    spec:
      template:
        spec:
          restartPolicy: Never
          containers:
          - name: main
            image: busybox:1.37
            command: ["sh", "-c", "echo digest"]
EOF2
for i in 1 2 3; do kubectl -n mon-cron create job seed-$i --from=cronjob/reconcile; done
wait_for 60 bash -c '[ "$(kubectl -n mon-cron get pods --field-selector=status.phase=Running -o name | wc -l)" -ge 3 ]'
cat <<EOF2 | kubectl apply -f -
apiVersion: apps/v1
kind: Deployment
metadata:
  name: billing
  namespace: mon-cron
spec:
  replicas: 2
  selector:
    matchLabels:
      app: billing
  template:
    metadata:
      labels:
        app: billing
    spec:
      terminationGracePeriodSeconds: 3
      containers:
      - name: main
        image: busybox:1.37
        command: ["sh", "-c", "sleep 36000"]
        resources:
          requests:
            cpu: ${b}m
EOF2
