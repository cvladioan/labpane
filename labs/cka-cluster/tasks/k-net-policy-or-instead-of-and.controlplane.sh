# incidents/c06-network.yaml k-net-policy-or-instead-of-and
fresh_ns net-inc4-db net-inc4-apps
k -n net-inc4-db run ledgerdb --image=nginx:1.27-alpine --port=80 -l app=ledgerdb
k -n net-inc4-db expose pod ledgerdb --port=80
k -n net-inc4-db annotate pod ledgerdb ticket=t-6104
k -n net-inc4-apps run api --image=busybox:1.37 -l role=api -- sleep 7200
k -n net-inc4-apps run batch --image=busybox:1.37 -l role=batch -- sleep 7200
wait_pod net-inc4-db ledgerdb
wait_pod net-inc4-apps api
wait_pod net-inc4-apps batch
k apply -f - <<'EOF2'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: ledgerdb-in
  namespace: net-inc4-db
spec:
  podSelector:
    matchLabels:
      app: ledgerdb
  policyTypes: [Ingress]
  ingress:
  - from:
    - namespaceSelector:
        matchLabels:
          kubernetes.io/metadata.name: net-inc4-apps
    - podSelector:
        matchLabels:
          role: api
    ports:
    - protocol: TCP
      port: 80
EOF2
sleep 3
