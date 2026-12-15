# items/c06-network.yaml lab15
rm -f /opt/answers/nw-x-label.txt
fresh_ns nw-x-a nw-x-b
k -n nw-x-b create deployment api --image=nginx:1.27-alpine
k -n nw-x-b expose deployment api --port=80
wait_rollout nw-x-b deploy/api
k -n nw-x-b apply -f - <<'EOF2'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: api-in
spec:
  podSelector:
    matchLabels:
      app: api
  policyTypes: [Ingress]
  ingress:
  - from:
    - namespaceSelector:
        matchLabels:
          team: front
    ports:
    - port: 80
EOF2
k -n nw-x-a run client --image=busybox:1.37 --command -- sleep 7200
wait_pod nw-x-a client
