# items/c04-pod-network.yaml d9
fresh_ns net-egress
k -n net-egress create deployment store --image=nginx:1.27-alpine
k -n net-egress expose deployment store --port=80
k -n net-egress create deployment audit --image=nginx:1.27-alpine
k -n net-egress expose deployment audit --port=80
k -n net-egress run report --image=busybox:1.37 --labels=app=report -- sleep 3600
wait_rollout net-egress deploy/store
wait_rollout net-egress deploy/audit
k -n net-egress wait --for=condition=Ready pod/report --timeout=90s
k -n net-egress apply -f - <<'YAML'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: report-deny
spec:
  podSelector:
    matchLabels:
      app: report
  policyTypes:
  - Egress
YAML
