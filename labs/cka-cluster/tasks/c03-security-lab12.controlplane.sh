# items/c03-security.yaml lab12
fresh_ns sec-lab12
k -n sec-lab12 apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: ticker
spec:
  replicas: 1
  selector:
    matchLabels: {app: ticker}
  template:
    metadata:
      labels: {app: ticker}
    spec:
      securityContext:
        runAsNonRoot: true
        runAsUser: 1000
      containers:
      - name: ticker
        image: busybox:1.37
        command: ["sleep", "3600"]
        securityContext:
          runAsUser: 0
YAML
wait_for 40 bash -c 'kubectl -n sec-lab12 get pods -o jsonpath={.items[*].status.containerStatuses[*].state.waiting.reason} | grep -q CreateContainerConfigError'
