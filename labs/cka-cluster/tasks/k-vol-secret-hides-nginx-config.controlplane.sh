# incidents/c05-volumes.yaml k-vol-secret-hides-nginx-config
fresh_ns volinc4
k -n volinc4 create secret generic edge-tls --from-literal=cert.pem=dummy-cert --from-literal=key.pem=dummy-key
k apply -f - <<'EOF2'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: edge
  namespace: volinc4
  annotations:
    ticket: t-2287
spec:
  replicas: 1
  selector:
    matchLabels:
      app: edge
  template:
    metadata:
      labels:
        app: edge
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
        volumeMounts:
        - name: tls
          mountPath: /etc/nginx
      volumes:
      - name: tls
        secret:
          secretName: edge-tls
EOF2
sleep 10
