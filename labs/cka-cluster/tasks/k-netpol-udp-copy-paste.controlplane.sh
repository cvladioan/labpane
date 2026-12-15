# incidents/c04-netpol.yaml k-netpol-udp-copy-paste
fresh_ns np-gallery
k -n np-gallery run gallery --image=nginx:1.27-alpine --port=80 -l app=gallery
k -n np-gallery expose pod gallery --port=80
k -n np-gallery annotate pod gallery ticket=t-7013
k -n np-gallery run viewer --image=busybox:1.37 -l role=viewer -- sleep 3600
k -n np-gallery run stranger --image=busybox:1.37 -l role=stranger -- sleep 3600
wait_pod np-gallery gallery
wait_pod np-gallery viewer
wait_pod np-gallery stranger
k apply -f - <<'EOF'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: gallery-in
  namespace: np-gallery
spec:
  podSelector:
    matchLabels:
      app: gallery
  policyTypes: [Ingress]
  ingress:
  - from:
    - podSelector:
        matchLabels:
          role: viewer
    ports:
    - protocol: UDP
      port: 80
EOF
