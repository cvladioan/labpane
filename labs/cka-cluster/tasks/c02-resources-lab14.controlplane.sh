# items/c02-resources.yaml lab14
fresh_ns resl14
k -n resl14 apply -f - <<'YAML'
apiVersion: v1
kind: ResourceQuota
metadata:
  name: team
spec:
  hard:
    requests.cpu: 500m
    limits.memory: 512Mi
    requests.storage: 1Gi
    persistentvolumeclaims: "2"
YAML
