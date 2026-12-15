# incidents/c01-pods.yaml k-pods-env-not-string
fresh_ns pods-gateway
cat > /root/pods-gateway.yaml <<'EOF'
apiVersion: v1
kind: Pod
metadata:
  name: gateway
  namespace: pods-gateway
spec:
  containers:
  - name: gateway
    image: busybox:1.37
    env:
    - name: PORT
      value: 8080
    - name: VERBOSE
      value: true
    command: ["sh", "-c", "echo port=$PORT verbose=$VERBOSE; sleep 3600"]
EOF
k apply -f /root/pods-gateway.yaml || true
