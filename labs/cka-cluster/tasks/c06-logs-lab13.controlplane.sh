# items/c06-logs.yaml lab13
rm -f /opt/answers/logs-lab13-key.txt
fresh_ns logs-lab13
k -n logs-lab13 apply -f - <<'EOF'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: store
spec:
  replicas: 1
  selector:
    matchLabels: {app: store}
  template:
    metadata:
      labels: {app: store}
    spec:
      containers:
      - name: web
        image: nginx:1.27-alpine
---
apiVersion: v1
kind: Service
metadata:
  name: store
spec:
  selector: {app: store}
  ports:
  - port: 80
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: store-in
spec:
  podSelector:
    matchLabels: {app: store}
  policyTypes: [Ingress]
  ingress:
  - from:
    - podSelector:
        matchLabels: {role: frontend}
    ports:
    - port: 80
---
apiVersion: v1
kind: Pod
metadata:
  name: probe
  labels: {role: probe}
spec:
  containers:
  - name: caller
    image: busybox:1.37
    command: ["sh", "-c"]
    args:
    - |
      while true; do
        if wget -q -T 2 -O /dev/null http://store/; then echo "store reachable"; else echo "store timeout"; fi
        sleep 3
      done
---
apiVersion: v1
kind: Pod
metadata:
  name: stranger
  labels: {role: other}
spec:
  containers:
  - name: sh
    image: busybox:1.37
    command: ["sleep", "3600"]
EOF
wait_rollout logs-lab13 deploy/store
wait_pod logs-lab13 probe
wait_pod logs-lab13 stranger
wait_for 40 sh -c "k -n logs-lab13 logs probe --tail=1 | grep -q timeout"
