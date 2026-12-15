# items/c06-logs.yaml lab10
fresh_ns logs-lab10
k -n logs-lab10 apply -f - <<'EOF'
apiVersion: batch/v1
kind: Job
metadata:
  name: nightly
spec:
  backoffLimit: 1
  template:
    spec:
      restartPolicy: Never
      containers:
      - name: sync
        image: busybox:1.37
        command: ["sh", "-c"]
        args:
        - |
          echo "part-05 ok"
          echo "part-06 ok"
          echo "ERROR checksum mismatch for part-07 expected=ab12 got=ff09" >&2
          exit 1
EOF
k -n logs-lab10 wait --for=condition=Failed job/nightly --timeout=120s
