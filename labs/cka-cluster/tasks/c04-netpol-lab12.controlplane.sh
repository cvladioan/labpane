# items/c04-netpol.yaml lab12
fresh_ns np-envs
k -n np-envs run web --image=nginx:1.27-alpine --port=80 -l app=web
k -n np-envs expose pod web --port=80
k -n np-envs run c-prod --image=busybox:1.37 -l env=prod -- sleep 3600
k -n np-envs run c-stage --image=busybox:1.37 -l env=stage -- sleep 3600
k -n np-envs run c-dev --image=busybox:1.37 -l env=dev -- sleep 3600
k -n np-envs run c-canary --image=busybox:1.37 -l env=prod,canary=true -- sleep 3600
k apply -f - <<'EOF'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: default-deny
  namespace: np-envs
spec:
  podSelector: {}
  policyTypes: [Ingress]
EOF
wait_pod np-envs web
wait_pod np-envs c-prod
wait_pod np-envs c-stage
wait_pod np-envs c-dev
wait_pod np-envs c-canary
