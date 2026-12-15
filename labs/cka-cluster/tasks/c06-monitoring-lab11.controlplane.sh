# items/c06-monitoring.yaml lab11
fresh_ns mon-oom
cat <<'EOF2' | kubectl apply -f -
apiVersion: apps/v1
kind: Deployment
metadata:
  name: sessionstore
  namespace: mon-oom
  annotations:
    ticket: t-3902
spec:
  replicas: 1
  selector:
    matchLabels:
      app: sessionstore
  template:
    metadata:
      labels:
        app: sessionstore
    spec:
      terminationGracePeriodSeconds: 3
      containers:
      - name: main
        image: busybox:1.37
        command: ["sh", "-c", "dd if=/dev/zero of=/mem/blob bs=1M count=120; sleep 36000"]
        volumeMounts:
        - name: mem
          mountPath: /mem
        resources:
          limits:
            memory: 80Mi
      volumes:
      - name: mem
        emptyDir:
          medium: Memory
EOF2
wait_for 60 bash -c 'kubectl -n mon-oom get pod -l app=sessionstore -o jsonpath="{.items[0].status.containerStatuses[0].restartCount}" | grep -E "^[1-9]" >/dev/null'
