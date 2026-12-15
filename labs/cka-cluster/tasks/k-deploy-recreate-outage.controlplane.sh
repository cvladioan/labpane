# incidents/c02-deployments.yaml k-deploy-recreate-outage
fresh_ns pay
k -n pay create deployment gateway --image=nginx:1.27-alpine --replicas=3
wait_rollout pay deploy/gateway
k -n pay annotate deploy/gateway labpane/original=yes
k -n pay patch deploy gateway -p '{"spec":{"strategy":{"type":"Recreate","rollingUpdate":null}}}'
