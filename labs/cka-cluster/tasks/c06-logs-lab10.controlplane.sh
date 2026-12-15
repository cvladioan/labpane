# items/c06-logs.yaml lab10
rm -f /opt/answers/logs-lab10-part.txt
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
        env:
        - name: PARTS
          value: "05 06 07"
        command: ["sh", "-c"]
        args:
        - |
          n=0
          for p in $PARTS; do
            if [ "$p" = "07" ]; then
              echo "ERROR checksum mismatch for part-07 expected=ab12 got=ff09" >&2
              exit 1
            fi
            echo "part-$p ok"
            n=$((n+1))
          done
          echo "synced $n parts"
EOF
k -n logs-lab10 wait --for=condition=Failed job/nightly --timeout=120s
