# items/c02-resources.yaml lab8
fresh_ns resl8
k -n resl8 apply -f - <<'YAML'
apiVersion: v1
kind: LimitRange
metadata:
  name: caps
  namespace: resl8
spec:
  limits:
  - type: Container
    max: {cpu: 500m}
YAML
k -n resl8 create deployment render --image=nginx:1.27-alpine --replicas=2
k -n resl8 set resources deploy/render --requests=cpu=100m --limits=cpu=2
wait_for 30 k -n resl8 get rs -o name
