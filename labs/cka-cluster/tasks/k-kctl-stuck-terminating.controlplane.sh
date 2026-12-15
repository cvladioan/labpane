# incidents/c01-kubectl.yaml k-kctl-stuck-terminating
fresh_ns kctl-inc-term
cat <<'EOF' | k -n kctl-inc-term apply -f -
apiVersion: batch/v1
kind: Job
metadata:
  name: nightly-report
spec:
  template:
    spec:
      restartPolicy: Never
      containers:
      - name: report
        image: busybox:1.37
        command: ["sleep", "3600"]
---
apiVersion: batch/v1
kind: Job
metadata:
  name: nightly-export
  finalizers:
  - kctl.example.com/archive
spec:
  template:
    spec:
      restartPolicy: Never
      containers:
      - name: export
        image: busybox:1.37
        command: ["sleep", "3600"]
EOF
wait_for 60 bash -c '[ "$(kubectl -n kctl-inc-term get job nightly-report -o jsonpath={.status.active})" = 1 ]'
k -n kctl-inc-term delete job nightly-export --wait=false
