# items/c06-monitoring.yaml lab12
fresh_ns mon-warn
rm -f /opt/answers/mon-warn.txt
cat <<'EOF2' | kubectl apply -f -
apiVersion: v1
kind: Pod
metadata:
  name: cfgmiss
  namespace: mon-warn
  annotations:
    ticket: t-8841
spec:
  containers:
  - name: main
    image: busybox:1.37
    command: ["sh", "-c", "sleep 36000"]
    env:
    - name: MODE
      valueFrom:
        configMapKeyRef:
          name: app-settings
          key: mode
EOF2
wait_for 60 bash -c 'kubectl -n mon-warn get events --field-selector type=Warning -o name | grep . >/dev/null'
