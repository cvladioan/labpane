# items/c04-services.yaml lab6
fresh_ns svc-l6
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: ring
  namespace: svc-l6
spec:
  replicas: 2
  serviceName: ring
  selector:
    matchLabels:
      app: ring
  template:
    metadata:
      labels:
        app: ring
    spec:
      containers:
      - name: node
        image: registry.k8s.io/e2e-test-images/agnhost:2.53
        args: ["netexec", "--http-port=8080"]
        ports:
        - containerPort: 8080
YAML
k -n svc-l6 run client --image=busybox:1.37 --command -- sleep 3600
k -n svc-l6 rollout status sts/ring --timeout=90s
wait_pod svc-l6 client
