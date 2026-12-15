# items/c02-scheduling.yaml lab6
fresh_ns sched-anti
k -n sched-anti apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: shard
spec:
  replicas: 3
  selector:
    matchLabels:
      app: shard
  template:
    metadata:
      labels:
        app: shard
    spec:
      tolerations:
      - key: node-role.kubernetes.io/control-plane
        operator: Exists
        effect: NoSchedule
      affinity:
        podAntiAffinity:
          requiredDuringSchedulingIgnoredDuringExecution:
          - labelSelector:
              matchLabels:
                app: shard
            topologyKey: kubernetes.io/hostname
      containers:
      - name: nginx
        image: nginx:1.27-alpine
YAML
wait_for 60 bash -c '[ "$(kubectl -n sched-anti get deploy shard -o jsonpath={.status.readyReplicas})" = 2 ]'
