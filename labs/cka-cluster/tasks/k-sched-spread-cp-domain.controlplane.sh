# incidents/c02-scheduling.yaml k-sched-spread-cp-domain
fresh_ns sched-grid
k -n sched-grid apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: grid
  annotations:
    ticket: t-7203
spec:
  replicas: 4
  selector:
    matchLabels:
      app: grid
  template:
    metadata:
      labels:
        app: grid
    spec:
      topologySpreadConstraints:
      - maxSkew: 1
        topologyKey: kubernetes.io/hostname
        whenUnsatisfiable: DoNotSchedule
        labelSelector:
          matchLabels:
            app: grid
      containers:
      - name: app
        image: nginx:1.27-alpine
YAML
wait_for 60 bash -c '[ "$(kubectl -n sched-grid get deploy grid -o jsonpath={.status.readyReplicas})" = 1 ]'
