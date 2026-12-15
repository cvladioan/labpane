# items/c06-logs.yaml lab1
rm -f /opt/answers/logs-lab1-audit.txt
fresh_ns logs-lab1
k -n logs-lab1 apply -f - <<'EOF'
apiVersion: v1
kind: Pod
metadata:
  name: emitter
spec:
  containers:
  - name: web
    image: busybox:1.37
    command: ["sh", "-c", "echo web ready; echo web serving; sleep 3600"]
  - name: audit
    image: busybox:1.37
    command: ["sh", "-c", "echo audit login user=mara; echo audit export rows=40; echo audit finished code=7731; sleep 3600"]
EOF
wait_pod logs-lab1 emitter
