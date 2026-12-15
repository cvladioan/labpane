# items/c06-network.yaml lab6
fresh_ns nw-lbl
k -n nw-lbl run vault --image=nginx:1.27-alpine --port=80 -l app=vault
k -n nw-lbl expose pod vault --port=80
k -n nw-lbl run auditor --image=busybox:1.37 -l role=readers -- sleep 7200
k -n nw-lbl run stranger --image=busybox:1.37 -l role=other -- sleep 7200
wait_pod nw-lbl vault
wait_pod nw-lbl auditor
wait_pod nw-lbl stranger
k apply -f - <<'EOF2'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: vault-in
  namespace: nw-lbl
spec:
  podSelector:
    matchLabels:
      app: vault
  policyTypes: [Ingress]
  ingress:
  - from:
    - podSelector:
        matchLabels:
          role: reader
    ports:
    - protocol: TCP
      port: 80
EOF2
sleep 3
