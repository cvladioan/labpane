# items/c04-services.yaml lab15
fresh_ns svc-l15
k -n svc-l15 apply -f - <<'YAML'
apiVersion: v1
kind: ConfigMap
metadata:
  name: gateway-conf
data:
  default.conf: |
    server {
      listen 8081;
      location / {
        default_type text/plain;
        return 200 "gateway ok\n";
      }
    }
YAML
k -n svc-l15 create deployment gateway --image=nginx:1.27-alpine --replicas=2
k -n svc-l15 run client --image=busybox:1.37 --command -- sleep 3600
wait_rollout svc-l15 deploy/gateway
wait_pod svc-l15 client
