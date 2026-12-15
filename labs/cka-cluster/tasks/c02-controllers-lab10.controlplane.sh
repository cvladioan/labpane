# items/c02-controllers.yaml lab10
fresh_ns ctl-lab10
k -n ctl-lab10 create service clusterip webhead --tcp=80:80
k -n ctl-lab10 apply -f - <<'EOF'
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: web
spec:
  serviceName: webhead
  replicas: 2
  selector:
    matchLabels:
      app: webhead
  template:
    metadata:
      labels:
        app: webhead
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
EOF
k -n ctl-lab10 rollout status sts/web --timeout=100s
k -n ctl-lab10 label pod web-0 keep=yes
