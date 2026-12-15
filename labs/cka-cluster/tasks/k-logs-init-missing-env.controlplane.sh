# incidents/c06-logs.yaml k-logs-init-missing-env
fresh_ns logs-inc2
k -n logs-inc2 create configmap site-settings --from-literal=region=eu-west --from-literal=theme=light
k -n logs-inc2 apply -f - <<'EOF'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: docs-portal
  annotations:
    ticket: t-7712
spec:
  replicas: 1
  selector:
    matchLabels: {app: docs-portal}
  template:
    metadata:
      labels: {app: docs-portal}
    spec:
      initContainers:
      - name: check-env
        image: busybox:1.37
        command: ["sh", "-c"]
        args:
        - |
          if [ -z "$SITE_REGION" ]; then
            echo "FATAL SITE_REGION is not set" >&2
            exit 1
          fi
          echo "region $SITE_REGION ok"
      containers:
      - name: web
        image: nginx:1.27-alpine
EOF
for i in $(seq 1 60); do
  if k -n logs-inc2 logs deploy/docs-portal -c check-env 2>/dev/null | grep -q FATAL; then break; fi
  sleep 2
done
