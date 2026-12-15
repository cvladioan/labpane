# incidents/c02-config.yaml k-cfg-subpath-never-refreshes
fresh_ns cfg-inc-sub
k -n cfg-inc-sub create configmap limits-conf --from-literal=limits.conf=max_clients=50
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: portal
  namespace: cfg-inc-sub
  annotations:
    ticket: t-8830
spec:
  replicas: 1
  selector:
    matchLabels:
      app: portal
  template:
    metadata:
      labels:
        app: portal
    spec:
      containers:
      - name: main
        image: busybox:1.37
        command: ["sleep", "3600"]
        volumeMounts:
        - name: limits
          mountPath: /etc/portal/limits.conf
          subPath: limits.conf
      volumes:
      - name: limits
        configMap:
          name: limits-conf
YAML
wait_rollout cfg-inc-sub deploy/portal
k -n cfg-inc-sub patch configmap limits-conf -p '{"data":{"limits.conf":"max_clients=200"}}'
