# incidents/c02-scheduling.yaml k-sched-spread-mindomains
k label node cka-worker labpane/zone=a --overwrite
fresh_ns sched-zone
k -n sched-zone apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: ingest
  annotations:
    ticket: t-7203
spec:
  replicas: 4
  selector:
    matchLabels:
      app: ingest
  template:
    metadata:
      labels:
        app: ingest
    spec:
      topologySpreadConstraints:
      - maxSkew: 1
        minDomains: 3
        topologyKey: labpane/zone
        whenUnsatisfiable: DoNotSchedule
        labelSelector:
          matchLabels:
            app: ingest
      containers:
      - name: app
        image: nginx:1.27-alpine
YAML
wait_for 60 bash -c '[ "$(kubectl -n sched-zone get deploy ingest -o jsonpath={.status.readyReplicas})" = 1 ]'
