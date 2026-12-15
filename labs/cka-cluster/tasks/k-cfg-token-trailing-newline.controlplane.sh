# incidents/c02-config.yaml k-cfg-token-trailing-newline
fresh_ns cfg-inc-tok
k apply -f - <<'YAML'
apiVersion: v1
kind: Secret
metadata:
  name: api-creds
  namespace: cfg-inc-tok
data:
  API_TOKEN: bWludC00NDE3Cg==
YAML
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: gateway
  namespace: cfg-inc-tok
  annotations:
    ticket: t-9540
spec:
  replicas: 1
  selector:
    matchLabels:
      app: gateway
  template:
    metadata:
      labels:
        app: gateway
    spec:
      containers:
      - name: main
        image: busybox:1.37
        command:
        - sh
        - -c
        - 'if [ "$API_TOKEN" = "mint-4417" ]; then echo token-ok; sleep 3600; else echo token rejected; exit 1; fi'
        env:
        - name: API_TOKEN
          valueFrom:
            secretKeyRef:
              name: api-creds
              key: API_TOKEN
YAML
wait_for 60 k -n cfg-inc-tok get pods -o name
