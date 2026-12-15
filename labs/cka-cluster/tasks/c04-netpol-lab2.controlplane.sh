# items/c04-netpol.yaml lab2
fresh_ns np-fe
k apply -f - <<'EOF'
apiVersion: v1
kind: Pod
metadata:
  name: api
  namespace: np-fe
  labels:
    app: api
spec:
  containers:
  - name: app
    image: registry.k8s.io/e2e-test-images/agnhost:2.53
    args: ["netexec", "--http-port=80"]
  - name: metrics
    image: registry.k8s.io/e2e-test-images/agnhost:2.53
    args: ["netexec", "--http-port=9100"]
---
apiVersion: v1
kind: Service
metadata:
  name: api
  namespace: np-fe
spec:
  selector:
    app: api
  ports:
  - {name: app, port: 80}
  - {name: metrics, port: 9100}
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: default-deny
  namespace: np-fe
spec:
  podSelector: {}
  policyTypes: [Ingress]
EOF
k -n np-fe run fe --image=busybox:1.37 -l role=frontend -- sleep 3600
k -n np-fe run mon --image=busybox:1.37 -l role=monitor -- sleep 3600
k -n np-fe run other --image=busybox:1.37 -l role=other -- sleep 3600
wait_pod np-fe api
wait_pod np-fe fe
wait_pod np-fe mon
wait_pod np-fe other
