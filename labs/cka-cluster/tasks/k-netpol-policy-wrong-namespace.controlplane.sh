# incidents/c04-netpol.yaml k-netpol-policy-wrong-namespace
fresh_ns np-parcel np-parcel-old
k -n np-parcel run parcel-db --image=nginx:1.27-alpine --port=80 -l app=parcel-db
k -n np-parcel expose pod parcel-db --port=80
k -n np-parcel annotate pod parcel-db ticket=t-7011
k -n np-parcel run tracker --image=busybox:1.37 -l role=tracker -- sleep 3600
k -n np-parcel run stranger --image=busybox:1.37 -l role=stranger -- sleep 3600
wait_pod np-parcel parcel-db
wait_pod np-parcel tracker
wait_pod np-parcel stranger
k apply -f - <<'EOF'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: default-deny-ingress
  namespace: np-parcel
spec:
  podSelector: {}
  policyTypes: [Ingress]
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: parcel-db-in
  namespace: np-parcel-old
spec:
  podSelector:
    matchLabels:
      app: parcel-db
  policyTypes: [Ingress]
  ingress:
  - from:
    - podSelector:
        matchLabels:
          role: tracker
    ports:
    - protocol: TCP
      port: 80
EOF
