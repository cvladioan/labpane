# items/c02-controllers.yaml lab17
fresh_ns ctl-lab17
k -n ctl-lab17 apply -f - <<'YAML'
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: web
spec:
  serviceName: webhead
  replicas: 2
  selector:
    matchLabels:
      app: web
  template:
    metadata:
      labels:
        app: web
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
        ports:
        - containerPort: 80
YAML
k -n ctl-lab17 run client --image=busybox:1.37 --labels=role=client -- sleep 3600
k -n ctl-lab17 run stranger --image=busybox:1.37 --labels=role=other -- sleep 3600
wait_rollout ctl-lab17 sts/web
wait_pod ctl-lab17 client
wait_pod ctl-lab17 stranger
