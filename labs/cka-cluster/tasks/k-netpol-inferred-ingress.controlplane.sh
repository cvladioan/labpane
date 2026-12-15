# incidents/c04-netpol.yaml k-netpol-inferred-ingress
fresh_ns np-feed
k -n np-feed run collector --image=nginx:1.27-alpine --port=80 -l app=collector
k -n np-feed expose pod collector --port=80
k -n np-feed run sink --image=nginx:1.27-alpine --port=80 -l app=sink
k -n np-feed expose pod sink --port=80
k -n np-feed run other --image=nginx:1.27-alpine --port=80 -l app=other
k -n np-feed expose pod other --port=80
k -n np-feed run prober --image=busybox:1.37 -l role=prober -- sleep 3600
wait_pod np-feed collector
wait_pod np-feed sink
wait_pod np-feed other
wait_pod np-feed prober
k apply -f - <<'EOF'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: collector-out
  namespace: np-feed
spec:
  podSelector:
    matchLabels:
      app: collector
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
  - to:
    - podSelector:
        matchLabels:
          app: sink
    ports:
    - protocol: TCP
      port: 80
EOF
