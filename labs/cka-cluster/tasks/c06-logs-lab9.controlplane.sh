# items/c06-logs.yaml lab9
rm -f /opt/answers/logs-lab9.txt
fresh_ns logs-lab9
k -n logs-lab9 apply -f - <<'EOF'
apiVersion: v1
kind: Pod
metadata:
  name: relay
spec:
  nodeName: cka-worker
  containers:
  - name: pump
    image: busybox:1.37
    command: ["sh", "-c"]
    args:
    - |
      i=1
      while [ $i -le 40 ]; do
        echo "relay seq=$i"
        i=$((i+1))
      done
      sleep 3600
EOF
wait_pod logs-lab9 relay
