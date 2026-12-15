# incidents/c04-services.yaml k-svc-local-policy-node
fresh_ns svcinc-cache
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: cache
  namespace: svcinc-cache
  annotations:
    ticket: t-5188
spec:
  replicas: 1
  selector:
    matchLabels:
      app: cache
  template:
    metadata:
      labels:
        app: cache
    spec:
      nodeSelector:
        kubernetes.io/hostname: cka-worker
      containers:
      - name: nginx
        image: nginx:1.27-alpine
---
apiVersion: v1
kind: Service
metadata:
  name: cache
  namespace: svcinc-cache
spec:
  selector:
    app: cache
  internalTrafficPolicy: Local
  ports:
  - port: 80
---
apiVersion: v1
kind: Pod
metadata:
  name: client-cp
  namespace: svcinc-cache
spec:
  nodeSelector:
    kubernetes.io/hostname: cka-control-plane
  tolerations:
  - key: node-role.kubernetes.io/control-plane
    operator: Exists
    effect: NoSchedule
  containers:
  - name: busybox
    image: busybox:1.37
    command: ["sleep", "3600"]
---
apiVersion: v1
kind: Pod
metadata:
  name: client-w
  namespace: svcinc-cache
spec:
  nodeSelector:
    kubernetes.io/hostname: cka-worker
  containers:
  - name: busybox
    image: busybox:1.37
    command: ["sleep", "3600"]
YAML
wait_rollout svcinc-cache deploy/cache
wait_pod svcinc-cache client-cp
wait_pod svcinc-cache client-w
