# incidents/c02-config.yaml k-cfg-secret-mode-nonroot
fresh_ns cfg-inc-mode
k -n cfg-inc-mode create secret generic feed-token --from-literal=token=tok-5521
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: reader
  namespace: cfg-inc-mode
  annotations:
    ticket: t-6602
spec:
  replicas: 2
  selector:
    matchLabels:
      app: reader
  template:
    metadata:
      labels:
        app: reader
    spec:
      securityContext:
        runAsUser: 1000
      containers:
      - name: main
        image: busybox:1.37
        command: ["sleep", "3600"]
        readinessProbe:
          exec:
            command: ["cat", "/etc/feed/token"]
          periodSeconds: 3
        volumeMounts:
        - name: feed
          mountPath: /etc/feed
          readOnly: true
      volumes:
      - name: feed
        secret:
          secretName: feed-token
          defaultMode: 0400
YAML
wait_for 60 k -n cfg-inc-mode get pods -o name
