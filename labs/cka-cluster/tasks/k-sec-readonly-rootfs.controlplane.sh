# incidents/c03-security.yaml k-sec-readonly-rootfs
fresh_ns sec-i2
k -n sec-i2 apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: spool
  annotations:
    labpane/ticket: t-7342
spec:
  replicas: 1
  selector:
    matchLabels: {app: spool}
  template:
    metadata:
      labels: {app: spool}
    spec:
      containers:
      - name: spool
        image: busybox:1.37
        command: ["sh", "-c", "echo $$ > /tmp/spool.pid && sleep 3600"]
        securityContext:
          readOnlyRootFilesystem: true
YAML
