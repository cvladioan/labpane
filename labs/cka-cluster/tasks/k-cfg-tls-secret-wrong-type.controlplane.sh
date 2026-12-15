# incidents/c02-config.yaml k-cfg-tls-secret-wrong-type
fresh_ns cfg-inc-tls
mkdir -p /opt/cfglab/inc-tls
openssl req -x509 -newkey rsa:2048 -nodes -keyout /opt/cfglab/inc-tls/server.key -out /opt/cfglab/inc-tls/server.crt -subj /CN=portal.cfg.test -days 30 2>/dev/null
k -n cfg-inc-tls create secret generic portal-tls --from-file=crt=/opt/cfglab/inc-tls/server.crt --from-file=key=/opt/cfglab/inc-tls/server.key
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: portal
  namespace: cfg-inc-tls
  annotations:
    ticket: t-9377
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
        command:
        - sh
        - -c
        - 'if [ -s /certs/tls.crt ] && [ -s /certs/tls.key ]; then echo certs-loaded; sleep 3600; else echo missing certs >&2; exit 1; fi'
        volumeMounts:
        - name: tls
          mountPath: /certs
          readOnly: true
      volumes:
      - name: tls
        secret:
          secretName: portal-tls
YAML
wait_for 60 k -n cfg-inc-tls get pods -o name
