# items/c02-scheduling.yaml lab12
mkdir -p /opt/answers
rm -f /opt/answers/sched-key.txt
k label node cka-worker labpane/media- 2>/dev/null || true
fresh_ns sched-ev
k -n sched-ev apply -f - <<'YAML'
apiVersion: v1
kind: Pod
metadata:
  name: scan
  annotations:
    ticket: t-88
spec:
  nodeSelector:
    labpane/media: nvme
  containers:
  - name: nginx
    image: nginx:1.27-alpine
YAML
