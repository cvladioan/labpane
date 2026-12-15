# items/c06-logs.yaml lab7
rm -f /opt/answers/logs-lab7-all.txt
fresh_ns logs-lab7
k -n logs-lab7 apply -f - <<'EOF'
apiVersion: v1
kind: Pod
metadata:
  name: mixer
spec:
  initContainers:
  - name: seed
    image: busybox:1.37
    command: ["sh", "-c", "echo seed loaded 3 rows"]
  containers:
  - name: api
    image: busybox:1.37
    command: ["sh", "-c", "echo api up; echo api route=/v1; echo api route=/v2; sleep 3600"]
  - name: worker
    image: busybox:1.37
    command: ["sh", "-c", "echo worker up; echo worker queue=default; sleep 3600"]
EOF
wait_pod logs-lab7 mixer
