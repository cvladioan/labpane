# incidents/c06-monitoring.yaml k-mon-sidecar-oomkill
fresh_ns mon-side
cat <<'EOF2' | kubectl apply -f -
apiVersion: apps/v1
kind: Deployment
metadata:
  name: orders
  namespace: mon-side
  annotations:
    ticket: t-5108
spec:
  replicas: 1
  selector:
    matchLabels:
      app: orders
  template:
    metadata:
      labels:
        app: orders
    spec:
      terminationGracePeriodSeconds: 3
      containers:
      - name: app
        image: busybox:1.37
        command: ["sh", "-c", "sleep 36000"]
        resources:
          limits:
            memory: 64Mi
      - name: shipper
        image: busybox:1.37
        command: ["sh", "-c", "dd if=/dev/zero of=/buf/data bs=1M count=60; sleep 36000"]
        volumeMounts:
        - name: buf
          mountPath: /buf
        resources:
          limits:
            memory: 40Mi
      volumes:
      - name: buf
        emptyDir:
          medium: Memory
EOF2
wait_for 60 bash -c 'kubectl -n mon-side get pod -l app=orders -o jsonpath="{.items[0].status.containerStatuses[*].restartCount}" | grep -E "[1-9]" >/dev/null'
