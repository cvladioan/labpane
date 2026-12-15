# incidents/c02-scheduling.yaml k-sched-podaffinity-selector
fresh_ns sched-cache sched-warm
k -n sched-cache apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: cache
  annotations:
    ticket: t-6044
spec:
  replicas: 1
  selector:
    matchLabels:
      app: redis-main
  template:
    metadata:
      labels:
        app: redis-main
        tier: cache
    spec:
      containers:
      - name: redis
        image: redis:7-alpine
YAML
wait_rollout sched-cache deploy/cache
k -n sched-warm apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: warmer
spec:
  replicas: 2
  selector:
    matchLabels:
      app: warmer
  template:
    metadata:
      labels:
        app: warmer
    spec:
      affinity:
        podAffinity:
          requiredDuringSchedulingIgnoredDuringExecution:
          - labelSelector:
              matchLabels:
                app: redis-main
            topologyKey: kubernetes.io/hostname
      containers:
      - name: app
        image: nginx:1.27-alpine
YAML
