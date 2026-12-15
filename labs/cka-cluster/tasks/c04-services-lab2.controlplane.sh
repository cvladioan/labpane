# items/c04-services.yaml lab2
rm -f /opt/answers/svc-l2-slice.txt
fresh_ns svc-l2
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: site
  namespace: svc-l2
spec:
  replicas: 2
  selector:
    matchLabels:
      app: site
  template:
    metadata:
      labels:
        app: site
    spec:
      containers:
      - name: web
        image: nginx:1.27-alpine
        ports:
        - name: web
          containerPort: 80
      - name: status
        image: registry.k8s.io/e2e-test-images/agnhost:2.53
        args: ["netexec", "--http-port=9090"]
        ports:
        - name: status
          containerPort: 9090
YAML
k -n svc-l2 run client --image=busybox:1.37 --command -- sleep 3600
wait_rollout svc-l2 deploy/site
wait_pod svc-l2 client
