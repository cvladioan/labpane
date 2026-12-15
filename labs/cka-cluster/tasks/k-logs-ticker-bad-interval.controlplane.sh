# incidents/c06-logs.yaml k-logs-ticker-bad-interval
fresh_ns logs-inc3
k -n logs-inc3 apply -f - <<'EOF'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: ticker
  annotations:
    ticket: t-8841
spec:
  replicas: 1
  selector:
    matchLabels: {app: ticker}
  template:
    metadata:
      labels: {app: ticker}
    spec:
      containers:
      - name: ticker
        image: busybox:1.37
        env:
        - name: INTERVAL
          value: 5s
        command: ["sh", "-c"]
        args:
        - |
          case "$INTERVAL" in
            ""|*[!0-9]*) echo "config error: INTERVAL must be a whole number of seconds, got [$INTERVAL]" >&2; exit 2 ;;
          esac
          while true; do echo tick; sleep "$INTERVAL"; done
EOF
for i in $(seq 1 60); do
  rc=$(k -n logs-inc3 get pod -l app=ticker -o jsonpath='{.items[0].status.containerStatuses[0].restartCount}' 2>/dev/null || true)
  [ "${rc:-0}" -ge 1 ] && break
  sleep 2
done
