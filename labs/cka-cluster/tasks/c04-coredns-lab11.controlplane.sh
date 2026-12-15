# items/c04-coredns.yaml lab11
fresh_ns dns-policy
k -n dns-policy create deployment queue --image=httpd:2.4-alpine
k -n dns-policy expose deployment queue --port=80
k -n dns-policy apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: reporter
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
      - name: main
        image: busybox:1.37
        command: ["sleep", "3600"]
YAML
k -n dns-policy run nodeish --image=busybox:1.37 -- sleep 3600
wait_rollout dns-policy deploy/queue
wait_rollout dns-policy deploy/reporter
wait_pod dns-policy nodeish
