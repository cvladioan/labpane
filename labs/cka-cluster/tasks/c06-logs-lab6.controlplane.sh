# items/c06-logs.yaml lab6
rm -f /opt/answers/logs-lab6-keyid.txt
fresh_ns logs-lab6
k -n logs-lab6 create secret generic gateway-keys --from-literal=K-4417=old-material
k -n logs-lab6 apply -f - <<'EOF'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: gateway
spec:
  replicas: 1
  selector:
    matchLabels: {app: gateway}
  template:
    metadata:
      labels: {app: gateway}
    spec:
      volumes:
      - name: keys
        secret:
          secretName: gateway-keys
      containers:
      - name: proxy
        image: busybox:1.37
        command: ["sh", "-c", "echo proxy listening; sleep 3600"]
      - name: auth
        image: busybox:1.37
        volumeMounts:
        - name: keys
          mountPath: /keys
        command: ["sh", "-c"]
        args:
        - |
          echo auth booting
          if [ ! -s /keys/K-4471 ]; then
            echo 'ERROR token signer unreachable key-id=K-4471' >&2
            exit 3
          fi
          echo "signer ready"
          sleep 3600
EOF
for i in $(seq 1 60); do
  rc=$(k -n logs-lab6 get pod -l app=gateway -o jsonpath='{.items[0].status.containerStatuses[?(@.name=="auth")].restartCount}' 2>/dev/null || true)
  [ "${rc:-0}" -ge 1 ] && break
  sleep 2
done
