# items/c03-security.yaml lab10
fresh_ns sec-lab10
k -n sec-lab10 create serviceaccount shared
for d in reporter fetcher; do
k -n sec-lab10 apply -f - <<YAML
apiVersion: apps/v1
kind: Deployment
metadata:
  name: $d
spec:
  replicas: 1
  selector:
    matchLabels: {app: $d}
  template:
    metadata:
      labels: {app: $d}
    spec:
      serviceAccountName: shared
      containers:
      - name: main
        image: busybox:1.37
        command: ["sleep", "3600"]
YAML
done
wait_rollout sec-lab10 deploy/reporter
wait_rollout sec-lab10 deploy/fetcher
