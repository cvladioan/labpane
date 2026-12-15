# incidents/c04-netpol.yaml k-netpol-dns-bare-podselector
fresh_ns np-ledger
k -n np-ledger run ledger-api --image=nginx:1.27-alpine --port=80 -l app=ledger-api
k -n np-ledger expose pod ledger-api --port=80
k -n np-ledger run ledger-admin --image=nginx:1.27-alpine --port=80 -l app=ledger-admin
k -n np-ledger expose pod ledger-admin --port=80
k -n np-ledger run reporter --image=busybox:1.37 -l role=reporter -- sleep 3600
k -n np-ledger annotate pod reporter ticket=t-7001
wait_pod np-ledger ledger-api
wait_pod np-ledger ledger-admin
wait_pod np-ledger reporter
k apply -f - <<'EOF'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: default-deny-egress
  namespace: np-ledger
spec:
  podSelector: {}
  policyTypes: [Egress]
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: reporter-egress
  namespace: np-ledger
spec:
  podSelector:
    matchLabels:
      role: reporter
  policyTypes: [Egress]
  egress:
  - to:
    - podSelector:
        matchLabels:
          k8s-app: kube-dns
    ports:
    - protocol: UDP
      port: 53
    - protocol: TCP
      port: 53
  - to:
    - podSelector:
        matchLabels:
          app: ledger-api
    ports:
    - protocol: TCP
      port: 80
EOF
