# items/c06-logs.yaml lab12
rm -f /opt/answers/logs-lab12-pod.txt
fresh_ns logs-lab12
k -n logs-lab12 apply -f - <<'EOF'
apiVersion: v1
kind: Service
metadata:
  name: shard
spec:
  clusterIP: None
  selector: {app: shard}
  ports:
  - port: 80
---
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: shard
spec:
  serviceName: shard
  replicas: 3
  podManagementPolicy: Parallel
  selector:
    matchLabels: {app: shard}
  template:
    metadata:
      labels: {app: shard}
    spec:
      containers:
      - name: app
        image: busybox:1.37
        command: ["sh", "-c"]
        args:
        - |
          echo "INFO starting"
          case "$(hostname)" in
            shard-2) echo "FATAL replica lag 912s" ;;
            *) echo "INFO replica in sync" ;;
          esac
          sleep 3600
EOF
k -n logs-lab12 rollout status sts/shard --timeout=90s
