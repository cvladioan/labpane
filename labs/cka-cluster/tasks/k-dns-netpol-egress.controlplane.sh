# incidents/c04-coredns.yaml k-dns-netpol-egress
fresh_ns dns-inc-pol
k -n dns-inc-pol create deployment api --image=httpd:2.4-alpine
k -n dns-inc-pol expose deployment api --port=80
k -n dns-inc-pol create deployment vault --image=httpd:2.4-alpine
k -n dns-inc-pol expose deployment vault --port=80
k -n dns-inc-pol apply -f - <<'EOF'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: client
spec:
  replicas: 1
  selector:
    matchLabels:
      app: client
  template:
    metadata:
      labels:
        app: client
    spec:
      containers:
      - name: poller
        image: busybox:1.37
        command:
        - sh
        - -c
        - 'while true; do if wget -q -T 3 -O /dev/null http://api; then echo ok; else echo fail; fi; sleep 3; done'
EOF
wait_rollout dns-inc-pol deploy/api
wait_rollout dns-inc-pol deploy/vault
wait_rollout dns-inc-pol deploy/client
k -n dns-inc-pol apply -f - <<'EOF'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: lockdown
  annotations:
    ticket: t-8107
spec:
  podSelector: {}
  policyTypes:
  - Egress
  egress:
  - to:
    - podSelector:
        matchLabels:
          app: api
    ports:
    - protocol: TCP
      port: 80
EOF
sleep 5
