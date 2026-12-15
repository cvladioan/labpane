# incidents/c04-coredns.yaml k-dns-policy-none-foreign-ns
fresh_ns dns-inc-policy
k -n dns-inc-policy create deployment metrics-api --image=httpd:2.4-alpine
k apply -f - <<'EOF'
apiVersion: v1
kind: Service
metadata:
  name: metrics-api
  namespace: dns-inc-policy
spec:
  clusterIP: 10.96.121.30
  selector:
    app: metrics-api
  ports:
  - port: 80
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: reports
  namespace: dns-inc-policy
  annotations:
    ticket: t-8103
spec:
  replicas: 1
  selector:
    matchLabels:
      app: reports
  template:
    metadata:
      labels:
        app: reports
    spec:
      dnsPolicy: None
      dnsConfig:
        nameservers:
        - 192.0.2.53
        searches:
        - corp.internal
      containers:
      - name: reports
        image: busybox:1.37
        command: ["sleep", "3600"]
EOF
wait_rollout dns-inc-policy deploy/metrics-api
wait_rollout dns-inc-policy deploy/reports
