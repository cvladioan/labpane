# items/c02-scheduling.yaml lab7
fresh_ns sched-pod
k -n sched-pod apply -f - <<'YAML'
apiVersion: v1
kind: Pod
metadata:
  name: vault
  labels:
    app: vault
spec:
  nodeSelector:
    node-role.kubernetes.io/control-plane: ""
  tolerations:
  - key: node-role.kubernetes.io/control-plane
    operator: Exists
    effect: NoSchedule
  containers:
  - name: nginx
    image: nginx:1.27-alpine
YAML
wait_pod sched-pod vault
