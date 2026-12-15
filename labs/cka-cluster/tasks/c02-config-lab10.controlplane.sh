# items/c02-config.yaml lab10
fresh_ns cfg-yaml
mkdir -p /opt/cfglab
cat > /opt/cfglab/db-secret.yaml <<'YAML'
apiVersion: v1
kind: Secret
metadata:
  name: db-access
  namespace: cfg-yaml
type: Opaque
data:
  username: reports
  password: tide-pool-17
YAML
