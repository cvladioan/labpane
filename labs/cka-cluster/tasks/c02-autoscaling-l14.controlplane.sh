# items/c02-autoscaling.yaml l14
fresh_ns resize-mem
k apply -f - <<'YAML'
apiVersion: v1
kind: Pod
metadata:
  name: warm
  namespace: resize-mem
  annotations:
    ticket: rm-1
spec:
  containers:
  - name: web
    image: nginx:1.27-alpine
    resizePolicy:
    - resourceName: cpu
      restartPolicy: NotRequired
    - resourceName: memory
      restartPolicy: RestartContainer
    resources:
      requests:
        cpu: 100m
        memory: 64Mi
      limits:
        cpu: 100m
        memory: 64Mi
YAML
wait_pod resize-mem warm
