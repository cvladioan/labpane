# incidents/c02-controllers.yaml k-ctl-drain-local-storage
fresh_ns ctl-drain
k -n ctl-drain apply -f - <<'EOF2'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: scratch
  annotations:
    ticket: t-5560
spec:
  replicas: 2
  selector:
    matchLabels:
      app: scratch
  template:
    metadata:
      labels:
        app: scratch
    spec:
      tolerations:
      - key: node-role.kubernetes.io/control-plane
        operator: Exists
        effect: NoSchedule
      affinity:
        nodeAffinity:
          preferredDuringSchedulingIgnoredDuringExecution:
          - weight: 100
            preference:
              matchExpressions:
              - key: kubernetes.io/hostname
                operator: In
                values: ["cka-worker"]
      containers:
      - name: app
        image: nginx:1.27-alpine
        volumeMounts:
        - name: tmp
          mountPath: /scratch
      volumes:
      - name: tmp
        emptyDir: {}
EOF2
wait_rollout ctl-drain deploy/scratch
# the incident only exists when at least one Pod sits on the worker
for try in 1 2 3 4 5; do
  on=$(k -n ctl-drain get pods -o jsonpath='{.items[*].spec.nodeName}')
  [[ "$on" == *cka-worker* ]] && break
  k -n ctl-drain delete pods -l app=scratch --wait=true >/dev/null
  wait_rollout ctl-drain deploy/scratch
done
[[ "$on" == *cka-worker* ]]
