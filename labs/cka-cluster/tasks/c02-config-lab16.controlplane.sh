# items/c02-config.yaml lab16
fresh_ns cfg-rbac
k -n cfg-rbac create configmap app-settings --from-literal=REGION=eu-north --from-literal=TIER=gold
k -n cfg-rbac create configmap other-settings --from-literal=REGION=us-east
