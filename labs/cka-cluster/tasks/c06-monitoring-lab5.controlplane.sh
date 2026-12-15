# items/c06-monitoring.yaml lab5
fresh_ns mon-lbl
rm -f /opt/answers/mon-lbl-batch.txt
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
        tier: $5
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
burn mon-lbl checkout 250m 'while true; do :; done' front
burn mon-lbl nightly-etl 130m 'while true; do :; done' batch
burn mon-lbl reindex 40m 'while true; do :; done' batch
wait_rollout mon-lbl deploy/checkout
wait_rollout mon-lbl deploy/nightly-etl
wait_rollout mon-lbl deploy/reindex
