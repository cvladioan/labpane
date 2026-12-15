# incidents/c01-kubectl.yaml k-kctl-stuck-terminating
fresh_ns kctl-inc-term
k -n kctl-inc-term run batch-reader --image=nginx:1.27-alpine --labels=app=reader
cat <<'EOF' | k -n kctl-inc-term apply -f -
apiVersion: v1
kind: Pod
metadata:
  name: batch-writer
  finalizers:
  - kctl.example.com/flush
spec:
  containers:
  - name: writer
    image: nginx:1.27-alpine
EOF
wait_pod kctl-inc-term batch-writer
wait_pod kctl-inc-term batch-reader
k -n kctl-inc-term delete pod batch-writer --wait=false
