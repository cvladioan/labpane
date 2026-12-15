# items/c02-resources.yaml lab9
fresh_ns resl9
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: cache
  namespace: resl9
spec:
  replicas: 1
  selector:
    matchLabels: {app: cache}
  template:
    metadata:
      labels: {app: cache}
    spec:
      containers:
      - name: filler
        image: busybox:1.37
        command: ["sh", "-c", "dd if=/dev/zero of=/scratch/blob bs=1M count=80 || exit 1; touch /tmp/ready; exec sleep 3600"]
        resources:
          requests: {memory: 40Mi}
          limits: {memory: 40Mi}
        readinessProbe:
          exec:
            command: ["cat", "/tmp/ready"]
          periodSeconds: 2
        volumeMounts:
        - {name: scratch, mountPath: /scratch}
      volumes:
      - name: scratch
        emptyDir: {medium: Memory}
YAML
