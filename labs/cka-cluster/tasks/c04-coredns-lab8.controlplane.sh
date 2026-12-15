# items/c04-coredns.yaml lab8
fresh_ns dns-rewrite
k -n dns-rewrite create deployment api --image=httpd:2.4-alpine
k apply -f - <<'EOF'
apiVersion: v1
kind: Service
metadata:
  name: api
  namespace: dns-rewrite
spec:
  clusterIP: 10.96.120.31
  selector:
    app: api
  ports:
  - port: 80
EOF
k -n dns-rewrite run probe --image=busybox:1.37 -- sleep 3600
wait_rollout dns-rewrite deploy/api
wait_pod dns-rewrite probe
