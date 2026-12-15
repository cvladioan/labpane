# items/c04-netpol.yaml lab7
fresh_ns np-vault
k -n np-vault run vault --image=nginx:1.27-alpine --port=80 -l app=vault
k -n np-vault expose pod vault --port=80
k -n np-vault run ci --image=busybox:1.37 -l role=ci -- sleep 3600
k -n np-vault run intruder --image=busybox:1.37 -l role=intruder -- sleep 3600
k apply -f - <<'EOF'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: vault-in
  namespace: np-vault
spec:
  podSelector:
    matchLabels:
      app: vault
  policyTypes: [Ingress]
  ingress:
  - from:
    - ipBlock:
        cidr: 10.96.0.0/12
EOF
wait_pod np-vault vault
wait_pod np-vault ci
wait_pod np-vault intruder
