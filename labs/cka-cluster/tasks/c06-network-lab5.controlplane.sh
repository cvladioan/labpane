# items/c06-network.yaml lab5
fresh_ns nw-dns
k -n nw-dns run backend --image=nginx:1.27-alpine --port=80 -l app=backend
k -n nw-dns expose pod backend --port=80
k -n nw-dns run other --image=nginx:1.27-alpine --port=80 -l app=other
k -n nw-dns expose pod other --port=80
k -n nw-dns run client --image=busybox:1.37 -l role=client -- sleep 7200
wait_pod nw-dns backend
wait_pod nw-dns other
wait_pod nw-dns client
k apply -f - <<'EOF2'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: client-egress
  namespace: nw-dns
spec:
  podSelector:
    matchLabels:
      role: client
  policyTypes: [Egress]
  egress:
  - to:
    - podSelector:
        matchLabels:
          app: backend
    ports:
    - protocol: TCP
      port: 80
EOF2
sleep 3
