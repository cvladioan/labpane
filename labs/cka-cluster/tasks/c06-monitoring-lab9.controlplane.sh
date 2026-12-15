# items/c06-monitoring.yaml lab9
fresh_ns mon-all-a mon-all-b
rm -f /opt/answers/mon-all-top.txt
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
        $4
    spec:
      terminationGracePeriodSeconds: 3
      containers:
      - name: main
        image: busybox:1.37
        command: ["sh", "-c", "while true; do :; done"]
        resources:
          limits:
            cpu: $3
EOF2
}
burn mon-all-a resizer 90m 'tier: worker'
burn mon-all-a scraper 280m 'role: misc'
burn mon-all-b encoder 220m 'tier: worker'
wait_rollout mon-all-a deploy/resizer
wait_rollout mon-all-a deploy/scraper
wait_rollout mon-all-b deploy/encoder
