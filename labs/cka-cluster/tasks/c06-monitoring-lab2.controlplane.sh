# items/c06-monitoring.yaml lab2
fresh_ns mon-mem
rm -f /opt/answers/mon-mem-top.txt
holder() {
cat <<EOF2 | kubectl apply -f -
apiVersion: apps/v1
kind: Deployment
metadata:
  name: $2
  namespace: $1
spec:
  replicas: 1
  selector:
    matchLabels:
      app: $2
  template:
    metadata:
      labels:
        app: $2
    spec:
      terminationGracePeriodSeconds: 3
      containers:
      - name: main
        image: busybox:1.37
        command: ["sh", "-c", "dd if=/dev/zero of=/mem/blob bs=1M count=$3; sleep 36000"]
        volumeMounts:
        - name: mem
          mountPath: /mem
        resources:
          limits:
            memory: 300Mi
      volumes:
      - name: mem
        emptyDir:
          medium: Memory
EOF2
}
holder mon-mem sessions 140
holder mon-mem catalog 45
holder mon-mem proxy 1
wait_rollout mon-mem deploy/sessions
wait_rollout mon-mem deploy/catalog
wait_rollout mon-mem deploy/proxy
