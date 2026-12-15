# items/c01-architecture.yaml lab3
mkdir -p /opt/answers
rm -f /opt/answers/arch-trace.txt
fresh_ns arch-trace
k -n arch-trace apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: tracer
spec:
  replicas: 2
  selector:
    matchLabels: {app: tracer}
  template:
    metadata:
      labels: {app: tracer}
    spec:
      containers:
      - name: web
        image: nginx:1.27-alpine
        resources:
          requests:
            cpu: "64"
YAML
sleep 8
