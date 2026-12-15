# items/c02-controllers.yaml lab7
fresh_ns ctl-lab7
k -n ctl-lab7 create deployment api --image=nginx:1.27-alpine --replicas=2
k -n ctl-lab7 run tester --image=busybox:1.37 -- sleep 3600
k -n ctl-lab7 apply -f - <<'YAML'
apiVersion: v1
kind: Service
metadata:
  name: api
spec:
  selector:
    app: api-v2
  ports:
  - port: 80
    targetPort: 80
YAML
wait_rollout ctl-lab7 deploy/api
wait_pod ctl-lab7 tester
