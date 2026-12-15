# items/c04-netpol.yaml lab16
fresh_ns np-n16 np-n16-out
k -n np-n16 run web --image=nginx:1.27-alpine --port=80 -l app=web
k -n np-n16 expose pod web --port=80
k -n np-n16 run peer --image=busybox:1.37 -l role=peer -- sleep 3600
k -n np-n16-out run probe --image=busybox:1.37 -l role=probe -- sleep 3600
k -n np-n16 create ingress site --class=traefik --rule="site.example.com/*=web:80"
wait_pod np-n16 web
wait_pod np-n16 peer
wait_pod np-n16-out probe
k apply -f - <<'EOF2'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: lock
  namespace: np-n16
spec:
  podSelector: {}
  policyTypes: [Ingress]
EOF2
