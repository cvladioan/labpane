# items/c02-controllers.yaml lab12
fresh_ns ctl-lab12
k -n ctl-lab12 apply -f - <<'YAML'
apiVersion: apps/v1
kind: DaemonSet
metadata:
  name: ssd-agent
spec:
  selector:
    matchLabels:
      app: ssd-agent
  updateStrategy:
    type: OnDelete
  template:
    metadata:
      labels:
        app: ssd-agent
    spec:
      nodeSelector:
        labpane/disk: ssd
      containers:
      - name: agent
        image: busybox:1.37
        command: ["sh", "-c", "sleep 3600"]
        env:
        - name: MODE
          value: slow
YAML
