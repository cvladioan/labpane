# incidents/c01-pods.yaml k-pods-command-replaces-entrypoint
fresh_ns pods-metrics
k apply -f - <<'EOF'
apiVersion: v1
kind: Pod
metadata:
  name: exporter
  namespace: pods-metrics
spec:
  containers:
  - name: server
    image: registry.k8s.io/e2e-test-images/agnhost:2.53
    command: ["netexec", "--http-port=8080"]
EOF
sleep 10
