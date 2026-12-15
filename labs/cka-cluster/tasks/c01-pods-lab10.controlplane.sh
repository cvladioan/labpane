# items/c01-pods.yaml lab10
fresh_ns pods-twin
k apply -f - <<'EOF'
apiVersion: v1
kind: Pod
metadata:
  name: twin
  namespace: pods-twin
spec:
  containers:
  - name: web
    image: nginx:1.27-alpine
  - name: echo
    image: registry.k8s.io/e2e-test-images/agnhost:2.53
    args: ["netexec", "--http-port=80"]
EOF
sleep 12
