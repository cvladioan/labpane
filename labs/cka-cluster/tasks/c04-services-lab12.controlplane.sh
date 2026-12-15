# items/c04-services.yaml lab12
fresh_ns svc-l12
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: duo
  namespace: svc-l12
spec:
  replicas: 2
  selector:
    matchLabels:
      app: duo
  template:
    metadata:
      labels:
        app: duo
    spec:
      containers:
      - name: front
        image: registry.k8s.io/e2e-test-images/agnhost:2.53
        args: ["netexec", "--http-port=8080"]
        ports:
        - name: web
          containerPort: 8080
      - name: console
        image: registry.k8s.io/e2e-test-images/agnhost:2.53
        args: ["netexec", "--http-port=9090", "--udp-port=9091"]
        ports:
        - name: admin
          containerPort: 9090
YAML
k -n svc-l12 run client --image=busybox:1.37 --command -- sleep 3600
wait_rollout svc-l12 deploy/duo
wait_pod svc-l12 client
