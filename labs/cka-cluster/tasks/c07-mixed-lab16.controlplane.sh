# items/c07-mixed.yaml lab16
rm -f /opt/answers/mx-dns-ip.txt /opt/answers/mx-dns-name.txt
fresh_ns mx-dns
k -n mx-dns create deployment catalog --image=nginx:1.27-alpine --port=80
wait_rollout mx-dns deploy/catalog
k -n mx-dns apply -f - <<'EOF2'
apiVersion: v1
kind: Service
metadata:
  name: catalog
spec:
  selector:
    app: catalog
  ports:
  - port: 80
    targetPort: 8080
EOF2
k -n mx-dns run client --image=busybox:1.37 --command -- sleep 7200
wait_pod mx-dns client
