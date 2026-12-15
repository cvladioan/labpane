# items/c06-logs.yaml lab4
rm -f /opt/answers/logs-lab4-key.txt
fresh_ns logs-lab4
k -n logs-lab4 apply -f - <<'EOF'
apiVersion: v1
kind: Pod
metadata:
  name: warmup
spec:
  initContainers:
  - name: fetch-config
    image: busybox:1.37
    command: ["sh", "-c", "echo fetching config; echo 'ERROR required key CACHE_REGION missing in /cfg/settings' >&2; exit 1"]
  containers:
  - name: app
    image: busybox:1.37
    command: ["sh", "-c", "echo app started; sleep 3600"]
EOF
for i in $(seq 1 60); do
  if k -n logs-lab4 logs warmup -c fetch-config 2>/dev/null | grep -q ERROR; then break; fi
  sleep 2
done
