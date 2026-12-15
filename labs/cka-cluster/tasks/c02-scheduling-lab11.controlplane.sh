# items/c02-scheduling.yaml lab11
fresh_ns sched-name
k -n sched-name apply -f - <<'YAML'
apiVersion: v1
kind: Pod
metadata:
  name: batch9
  labels:
    job: weekly
spec:
  schedulerName: weekly-scheduler
  containers:
  - name: nginx
    image: nginx:1.27-alpine
YAML
