# items/c04-coredns.yaml lab1
fresh_ns dns-lookup
rm -f /opt/answers/dns-ledger-name.txt /opt/answers/dns-ledger-ip.txt
k -n dns-lookup create deployment ledger --image=nginx:1.27-alpine
k apply -f - <<'EOF'
apiVersion: v1
kind: Service
metadata:
  name: ledger
  namespace: dns-lookup
spec:
  clusterIP: 10.96.120.20
  selector:
    app: ledger
  ports:
  - port: 80
EOF
k -n dns-lookup run probe --image=busybox:1.37 -- sleep 3600
wait_rollout dns-lookup deploy/ledger
wait_pod dns-lookup probe
