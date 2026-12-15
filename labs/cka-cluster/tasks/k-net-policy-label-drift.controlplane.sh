# incidents/c06-network.yaml k-net-policy-label-drift
fresh_ns net-inc3
k -n net-inc3 create deployment ledger --image=nginx:1.27-alpine
k -n net-inc3 expose deployment ledger --port=80
wait_rollout net-inc3 deploy/ledger
k -n net-inc3 apply -f - <<'EOF2'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: ledger-ingress
spec:
  podSelector:
    matchLabels:
      app: ledger
  policyTypes:
  - Ingress
  ingress:
  - from:
    - podSelector:
        matchLabels:
          role: reporter
    ports:
    - protocol: TCP
      port: 80
EOF2
k -n net-inc3 run reporter --image=busybox:1.37 --labels=role=reporters --command -- sleep 7200
k -n net-inc3 run stranger --image=busybox:1.37 --labels=role=other --command -- sleep 7200
wait_pod net-inc3 reporter
wait_pod net-inc3 stranger
