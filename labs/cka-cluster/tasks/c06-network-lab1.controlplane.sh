# items/c06-network.yaml lab1
fresh_ns nw-sel
k -n nw-sel create deployment shop --image=nginx:1.27-alpine --replicas=2
wait_rollout nw-sel deploy/shop
k -n nw-sel apply -f - <<'EOF2'
apiVersion: v1
kind: Service
metadata:
  name: shop
spec:
  selector:
    app: sohp
  ports:
  - port: 80
    targetPort: 80
EOF2
k -n nw-sel run client --image=busybox:1.37 --command -- sleep 7200
wait_pod nw-sel client
