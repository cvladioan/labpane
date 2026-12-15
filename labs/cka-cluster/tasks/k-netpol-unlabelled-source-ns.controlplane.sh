# incidents/c04-netpol.yaml k-netpol-unlabelled-source-ns
fresh_ns np-invoice np-billing np-guest
k -n np-invoice run invoice --image=nginx:1.27-alpine --port=80 -l app=invoice
k -n np-invoice expose pod invoice --port=80
k -n np-invoice annotate pod invoice ticket=t-7002
k -n np-billing run biller --image=busybox:1.37 -l role=biller -- sleep 3600
k -n np-guest run visitor --image=busybox:1.37 -l role=visitor -- sleep 3600
wait_pod np-invoice invoice
wait_pod np-billing biller
wait_pod np-guest visitor
k apply -f - <<'EOF'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: invoice-in
  namespace: np-invoice
spec:
  podSelector:
    matchLabels:
      app: invoice
  policyTypes: [Ingress]
  ingress:
  - from:
    - namespaceSelector:
        matchLabels:
          team: billing
EOF
