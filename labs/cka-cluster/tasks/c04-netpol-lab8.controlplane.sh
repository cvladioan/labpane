# items/c04-netpol.yaml lab8
fresh_ns np-range
k apply -f - <<'EOF'
apiVersion: v1
kind: Pod
metadata:
  name: multi
  namespace: np-range
  labels:
    app: multi
spec:
  containers:
  - name: c1
    image: registry.k8s.io/e2e-test-images/agnhost:2.53
    args: ["netexec", "--http-port=8081", "--udp-port=9081"]
  - name: c2
    image: registry.k8s.io/e2e-test-images/agnhost:2.53
    args: ["netexec", "--http-port=8082", "--udp-port=9082"]
  - name: c3
    image: registry.k8s.io/e2e-test-images/agnhost:2.53
    args: ["netexec", "--http-port=8090", "--udp-port=9090"]
---
apiVersion: v1
kind: Service
metadata:
  name: multi
  namespace: np-range
spec:
  selector:
    app: multi
  ports:
  - {name: p1, port: 8081}
  - {name: p2, port: 8082}
  - {name: p3, port: 8090}
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: default-deny
  namespace: np-range
spec:
  podSelector: {}
  policyTypes: [Ingress]
EOF
k -n np-range run client --image=busybox:1.37 -l role=client -- sleep 3600
wait_pod np-range multi
wait_pod np-range client
