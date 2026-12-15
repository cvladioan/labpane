# incidents/c06-network.yaml k-net-dnspolicy-default
fresh_ns net-inc5
k -n net-inc5 create deployment cms --image=nginx:1.27-alpine
k -n net-inc5 expose deployment cms --port=80
wait_rollout net-inc5 deploy/cms
k -n net-inc5 apply -f - <<'EOF2'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: reporter
  annotations:
    ticket: t-6105
spec:
  replicas: 1
  selector:
    matchLabels: {app: reporter}
  template:
    metadata:
      labels: {app: reporter}
    spec:
      dnsPolicy: Default
      containers:
      - name: busybox
        image: busybox:1.37
        command: ["sleep", "7200"]
EOF2
wait_rollout net-inc5 deploy/reporter
