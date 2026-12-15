# items/c06-monitoring.yaml lab1
fresh_ns mon-cpu
rm -f /opt/answers/mon-cpu-top.txt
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
burn mon-cpu thumbs 250m 'while true; do :; done'
burn mon-cpu mailer 80m 'while true; do :; done'
burn mon-cpu cache 100m 'sleep 36000'
wait_rollout mon-cpu deploy/thumbs
wait_rollout mon-cpu deploy/mailer
wait_rollout mon-cpu deploy/cache
