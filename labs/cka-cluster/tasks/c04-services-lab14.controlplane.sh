# items/c04-services.yaml lab14
rm -f /opt/answers/svc-l14-fqdn.txt
fresh_ns svc-l14-data svc-l14-app
k -n svc-l14-data create deployment ledger --image=nginx:1.27-alpine --replicas=2
k -n svc-l14-app run client --image=busybox:1.37 --command -- sleep 3600
wait_rollout svc-l14-data deploy/ledger
wait_pod svc-l14-app client
