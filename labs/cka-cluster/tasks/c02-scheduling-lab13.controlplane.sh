# items/c02-scheduling.yaml lab13
fresh_ns sched-ds
k -n sched-ds apply -f - <<'YAML'
apiVersion: apps/v1
kind: DaemonSet
metadata:
  name: nodewatch
spec:
  selector:
    matchLabels:
      app: nodewatch
  template:
    metadata:
      labels:
        app: nodewatch
    spec:
      containers:
      - name: watch
        image: busybox:1.37
        command: ["sleep", "3600"]
YAML
wait_for 60 bash -c '[ "$(kubectl -n sched-ds get ds nodewatch -o jsonpath={.status.numberReady})" = 1 ]'
