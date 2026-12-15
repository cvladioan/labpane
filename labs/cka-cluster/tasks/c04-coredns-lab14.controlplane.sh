# items/c04-coredns.yaml lab14
fresh_ns dns-egress
k -n dns-egress create deployment api --image=httpd:2.4-alpine
k -n dns-egress expose deployment api --port=80
k -n dns-egress create deployment other --image=httpd:2.4-alpine
k -n dns-egress expose deployment other --port=80
k -n dns-egress run client --image=busybox:1.37 --labels=app=client -- sleep 3600
wait_rollout dns-egress deploy/api
wait_rollout dns-egress deploy/other
wait_pod dns-egress client
k -n dns-egress apply -f - <<'YAML'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: lockdown
spec:
  podSelector: {}
  policyTypes: [Egress]
YAML
