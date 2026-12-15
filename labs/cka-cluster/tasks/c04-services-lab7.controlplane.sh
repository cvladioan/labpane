# items/c04-services.yaml lab7
fresh_ns svc-l7-app svc-l7-vendor
k -n svc-l7-vendor create deployment invoices --image=nginx:1.27-alpine --replicas=2
k -n svc-l7-vendor expose deployment invoices --port=80
k -n svc-l7-app run client --image=busybox:1.37 --command -- sleep 3600
wait_rollout svc-l7-vendor deploy/invoices
wait_pod svc-l7-app client
