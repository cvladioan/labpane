# items/c06-monitoring.yaml lab6
fresh_ns mon-req
rm -f /opt/answers/mon-req-biggest.txt /opt/answers/mon-req-busiest.txt
mk() {
cat <<EOF2 | kubectl apply -f -
apiVersion: apps/v1
kind: Deployment
metadata:
  name: $1
  namespace: mon-req
spec:
  replicas: 1
  selector:
    matchLabels:
      app: $1
  template:
    metadata:
      labels:
        app: $1
    spec:
      terminationGracePeriodSeconds: 3
      containers:
      - name: main
        image: busybox:1.37
        command: ["sh", "-c", "$4"]
        resources:
          requests:
            cpu: $2
          limits:
            cpu: $3
EOF2
}
mk ledger 400m 400m 'sleep 36000'
mk crunch 20m 150m 'while true; do :; done'
mk audit 100m 100m 'sleep 36000'
wait_rollout mon-req deploy/ledger
wait_rollout mon-req deploy/crunch
wait_rollout mon-req deploy/audit
