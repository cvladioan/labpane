# items/c04-netpol.yaml lab15
fresh_ns np-n15
k -n np-n15 create deployment api --image=registry.k8s.io/e2e-test-images/agnhost:2.53 --replicas=2 -- /agnhost netexec --http-port=8080
k -n np-n15 expose deployment api --port=80 --target-port=8080
k -n np-n15 run snoop --image=busybox:1.37 -l app=snoop -- sleep 3600
wait_rollout np-n15 deploy/api
wait_pod np-n15 snoop
k apply -f - <<'EOF2'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: deny-egress
  namespace: np-n15
spec:
  podSelector: {}
  policyTypes: [Egress]
EOF2
