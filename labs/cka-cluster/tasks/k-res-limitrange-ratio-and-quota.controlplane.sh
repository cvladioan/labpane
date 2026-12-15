# incidents/c02-resources.yaml k-res-limitrange-ratio-and-quota
fresh_ns res-inc-lr
k apply -f - <<'YAML'
apiVersion: v1
kind: LimitRange
metadata:
  name: rules
  namespace: res-inc-lr
spec:
  limits:
  - type: Container
    max: {cpu: 500m}
    maxLimitRequestRatio: {memory: "4"}
YAML
k -n res-inc-lr create quota gw-budget --hard=requests.memory=256Mi
k -n res-inc-lr create deployment gateway --image=nginx:1.27-alpine --replicas=3
k -n res-inc-lr set resources deploy/gateway --requests=cpu=100m,memory=64Mi --limits=cpu=1,memory=512Mi
k -n res-inc-lr annotate deploy/gateway ticket=t-4471
wait_for 30 k -n res-inc-lr get rs -o name
