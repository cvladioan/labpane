# items/c06-logs.yaml lab6
rm -f /opt/answers/logs-lab6-keyid.txt
fresh_ns logs-lab6
k -n logs-lab6 apply -f - <<'EOF'
apiVersion: v1
kind: Pod
metadata:
  name: gateway
spec:
  containers:
  - name: proxy
    image: busybox:1.37
    command: ["sh", "-c", "echo proxy listening; sleep 3600"]
  - name: auth
    image: busybox:1.37
    command: ["sh", "-c", "echo auth booting; echo 'ERROR token signer unreachable key-id=K-4471' >&2; exit 3"]
EOF
for i in $(seq 1 60); do
  rc=$(k -n logs-lab6 get pod gateway -o jsonpath='{.status.containerStatuses[?(@.name=="auth")].restartCount}' 2>/dev/null || true)
  [ "${rc:-0}" -ge 1 ] && break
  sleep 2
done
