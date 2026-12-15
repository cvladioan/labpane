# items/c06-monitoring.yaml lab3
fresh_ns mon-sorted
rm -f /opt/answers/mon-sorted.txt
burn() {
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
        command: ["sh", "-c", "$4"]
        resources:
          limits:
            cpu: $3
EOF2
}
burn mon-sorted ingest 250m 'while true; do :; done'
burn mon-sorted export 100m 'while true; do :; done'
burn mon-sorted status 100m 'sleep 36000'
wait_rollout mon-sorted deploy/ingest
wait_rollout mon-sorted deploy/export
wait_rollout mon-sorted deploy/status
