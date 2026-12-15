# items/c04-netpol.yaml lab3
fresh_ns np-data np-app np-batch
k -n np-data run db --image=nginx:1.27-alpine --port=80 -l app=db
k -n np-data expose pod db --port=80
k -n np-app run client --image=busybox:1.37 -l role=client -- sleep 3600
k -n np-batch run client --image=busybox:1.37 -l role=client -- sleep 3600
k apply -f - <<'EOF'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: default-deny
  namespace: np-data
spec:
  podSelector: {}
  policyTypes: [Ingress]
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: app-egress
  namespace: np-app
spec:
  podSelector: {}
  policyTypes: [Egress]
  egress:
  - to:
    - namespaceSelector:
        matchLabels:
          kubernetes.io/metadata.name: kube-system
      podSelector:
        matchLabels:
          k8s-app: kube-dns
    ports:
    - protocol: UDP
      port: 53
    - protocol: TCP
      port: 53
EOF
wait_pod np-data db
wait_pod np-app client
wait_pod np-batch client
