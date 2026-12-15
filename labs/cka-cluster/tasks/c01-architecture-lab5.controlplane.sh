# items/c01-architecture.yaml lab5
mkdir -p /opt/answers
rm -f /opt/answers/arch-svcproxy.txt /opt/answers/arch-endpoint-ctrl.txt
fresh_ns arch-svc
k -n arch-svc create deployment api --image=nginx:1.27-alpine --replicas=2
k -n arch-svc apply -f - <<'YAML'
apiVersion: v1
kind: Service
metadata:
  name: api
spec:
  selector:
    app: apii
  ports:
  - port: 80
    targetPort: 80
YAML
k -n arch-svc run client --image=busybox:1.37 -- sleep 3600
wait_rollout arch-svc deploy/api
wait_pod arch-svc client
