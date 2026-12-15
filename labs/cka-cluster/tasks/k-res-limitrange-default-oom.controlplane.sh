# incidents/c02-resources.yaml k-res-limitrange-default-oom
fresh_ns res-inc-oom
k apply -f - <<'YAML'
apiVersion: v1
kind: LimitRange
metadata:
  name: team-defaults
  namespace: res-inc-oom
spec:
  limits:
  - type: Container
    defaultRequest: {memory: 20Mi}
    default: {memory: 40Mi}
YAML
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: report
  namespace: res-inc-oom
  annotations:
    ticket: t-7710
spec:
  replicas: 1
  selector:
    matchLabels: {app: report}
  template:
    metadata:
      labels: {app: report}
    spec:
      containers:
      - name: gen
        image: busybox:1.37
        command: ["sh", "-c", "dd if=/dev/zero of=/scratch/blob bs=1M count=80 || exit 1; touch /tmp/ready; exec sleep 3600"]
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
