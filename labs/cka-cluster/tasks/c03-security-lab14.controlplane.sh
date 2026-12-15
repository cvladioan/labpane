# items/c03-security.yaml lab14
fresh_ns sec-lab14
k label ns sec-lab14 pod-security.kubernetes.io/enforce=restricted --overwrite
k -n sec-lab14 apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: billing
spec:
  replicas: 2
  selector:
    matchLabels: {app: billing}
  template:
    metadata:
      labels: {app: billing}
    spec:
      containers:
      - name: billing
        image: busybox:1.37
        command: ["sleep", "3600"]
YAML
