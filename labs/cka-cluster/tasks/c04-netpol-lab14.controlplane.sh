# items/c04-netpol.yaml lab14
fresh_ns np-n14-shop np-n14-edge
k apply -f - <<'EOF2'
apiVersion: v1
kind: Pod
metadata:
  name: cart
  namespace: np-n14-shop
  labels:
    app: cart
spec:
  containers:
  - name: web
    image: registry.k8s.io/e2e-test-images/agnhost:2.53
    args: ["netexec", "--http-port=8080"]
    ports:
    - name: http
      containerPort: 8080
---
apiVersion: v1
kind: Service
metadata:
  name: cart
  namespace: np-n14-shop
spec:
  selector:
    app: cart
  ports:
  - port: 80
    targetPort: http
EOF2
k -n np-n14-shop run checkout --image=busybox:1.37 -l role=checkout -- sleep 3600
k -n np-n14-edge run checkout --image=busybox:1.37 -l role=checkout -- sleep 3600
k -n np-n14-edge run crawler --image=busybox:1.37 -l role=crawler -- sleep 3600
wait_pod np-n14-shop cart
wait_pod np-n14-shop checkout
wait_pod np-n14-edge checkout
wait_pod np-n14-edge crawler
