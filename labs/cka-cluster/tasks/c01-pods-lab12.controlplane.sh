# items/c01-pods.yaml lab12
fresh_ns pods-meta
k -n pods-meta run cache --image=redis:7-alpine --port=6379 --labels=app=cache,tier=back,stage=beta
k -n pods-meta annotate pod cache origin=setup
k -n pods-meta apply -f - <<'YAML'
apiVersion: v1
kind: Service
metadata:
  name: cache
spec:
  selector:
    app: cache
    stage: ga
  ports:
  - port: 6379
    targetPort: 6379
YAML
wait_pod pods-meta cache
