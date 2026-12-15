# incidents/c04-netpol.yaml k-netpol-from-label-typo
fresh_ns np-notes
k -n np-notes run notes --image=nginx:1.27-alpine --port=80 -l app=notes
k -n np-notes expose pod notes --port=80
k -n np-notes annotate pod notes ticket=t-7012
k -n np-notes run web --image=busybox:1.37 -l tier=frontend -- sleep 3600
k -n np-notes run stranger --image=busybox:1.37 -l tier=guest -- sleep 3600
wait_pod np-notes notes
wait_pod np-notes web
wait_pod np-notes stranger
k apply -f - <<'EOF'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: notes-in
  namespace: np-notes
spec:
  podSelector:
    matchLabels:
      app: notes
  policyTypes: [Ingress]
  ingress:
  - from:
    - podSelector:
        matchLabels:
          tier: frontned
    ports:
    - protocol: TCP
      port: 80
EOF
