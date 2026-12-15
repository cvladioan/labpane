# items/c04-netpol.yaml lab4
fresh_ns np-reg np-ci
k -n np-reg run registry --image=nginx:1.27-alpine --port=80 -l app=registry
k -n np-reg expose pod registry --port=80
k -n np-reg run local-builder --image=busybox:1.37 -l role=builder -- sleep 3600
k -n np-ci run builder --image=busybox:1.37 -l role=builder -- sleep 3600
k -n np-ci run sidekick --image=busybox:1.37 -l role=helper -- sleep 3600
k apply -f - <<'EOF'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: allow-build
  namespace: np-reg
spec:
  podSelector:
    matchLabels:
      app: registry
  policyTypes: [Ingress]
  ingress:
  - from:
    - namespaceSelector:
        matchLabels:
          kubernetes.io/metadata.name: np-ci
    - podSelector:
        matchLabels:
          role: builder
EOF
wait_pod np-reg registry
wait_pod np-reg local-builder
wait_pod np-ci builder
wait_pod np-ci sidekick
