# items/c02-autoscaling.yaml l6
rm -f /opt/answers/top-busiest.txt
fresh_ns top-lab
k -n top-lab create deployment idle --image=nginx:1.27-alpine --replicas=2
k apply -f - <<'YAML'
apiVersion: v1
kind: Pod
metadata:
  name: burner
  namespace: top-lab
spec:
  containers:
  - name: spin
    image: busybox:1.37
    command: ["sh", "-c", "while true; do :; done"]
    resources:
      requests:
        cpu: 50m
      limits:
        cpu: 300m
YAML
wait_rollout top-lab deploy/idle
wait_pod top-lab burner
