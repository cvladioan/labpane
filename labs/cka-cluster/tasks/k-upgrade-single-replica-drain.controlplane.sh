# incidents/c03-upgrade.yaml k-upgrade-single-replica-drain
fresh_ns upg-mailer
k cordon cka-control-plane
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: mailer
  namespace: upg-mailer
  annotations:
    upg/ticket: m-77
spec:
  replicas: 1
  selector:
    matchLabels:
      app: mailer
  template:
    metadata:
      labels:
        app: mailer
    spec:
      tolerations:
      - key: node-role.kubernetes.io/control-plane
        operator: Exists
        effect: NoSchedule
      containers:
      - name: mailer
        image: nginx:1.27-alpine
YAML
k -n upg-mailer create pdb mailer-pdb --selector=app=mailer --min-available=1
wait_rollout upg-mailer deploy/mailer
k uncordon cka-control-plane
