# items/c02-scheduling.yaml lab14
rm -f /opt/answers/sched-reason.txt
fresh_ns sch-lab14
k -n sch-lab14 apply -f - <<'YAML'
apiVersion: v1
kind: Pod
metadata:
  name: bulk
spec:
  containers:
  - name: app
    image: nginx:1.27-alpine
    resources:
      requests:
        memory: 700Gi
YAML
wait_for 40 bash -c 'kubectl -n sch-lab14 describe pod bulk | grep -q FailedScheduling'
