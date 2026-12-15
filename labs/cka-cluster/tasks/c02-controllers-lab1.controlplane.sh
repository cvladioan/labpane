# items/c02-controllers.yaml lab1
fresh_ns ctl-lab1
k -n ctl-lab1 apply -f - <<'YAML'
apiVersion: apps/v1
kind: DaemonSet
metadata:
  name: node-agent
spec:
  selector:
    matchLabels:
      app: node-agent
  template:
    metadata:
      labels:
        app: node-agent
    spec:
      containers:
      - name: agent
        image: busybox:1.37
        command: ["sh", "-c", "echo level=$LEVEL; sleep 3600"]
        env:
        - name: LEVEL
          valueFrom:
            configMapKeyRef:
              name: agent-conf
              key: level
YAML
