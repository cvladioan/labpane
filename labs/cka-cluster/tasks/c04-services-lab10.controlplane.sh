# items/c04-services.yaml lab10
fresh_ns svc-l10
k -n svc-l10 create deployment edge --image=nginx:1.27-alpine --replicas=2
k -n svc-l10 expose deployment edge --port=80
k -n svc-l10 annotate svc edge ticket=t-310
k -n svc-l10 run client --image=busybox:1.37 --command -- sleep 3600
wait_rollout svc-l10 deploy/edge
wait_pod svc-l10 client
