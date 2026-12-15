# incidents/c04-coredns.yaml k-dns-short-name-other-namespace
fresh_ns dns-inc-front dns-inc-back
k -n dns-inc-back create deployment catalog --image=httpd:2.4-alpine
k -n dns-inc-back expose deployment catalog --port=80
k apply -f - <<'EOF'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: storefront
  namespace: dns-inc-front
  annotations:
    ticket: t-8105
spec:
  replicas: 1
  selector:
    matchLabels:
      app: storefront
  template:
    metadata:
      labels:
        app: storefront
    spec:
      containers:
      - name: poller
        image: busybox:1.37
        env:
        - name: CATALOG_URL
          value: http://catalog
        command:
        - sh
        - -c
        - 'while true; do if wget -q -T 3 -O /dev/null "$CATALOG_URL"; then echo ok; else echo fail; fi; sleep 3; done'
EOF
wait_rollout dns-inc-back deploy/catalog
wait_rollout dns-inc-front deploy/storefront
sleep 8
