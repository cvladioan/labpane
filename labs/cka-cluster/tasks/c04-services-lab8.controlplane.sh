# items/c04-services.yaml lab8
fresh_ns svc-l8
k -n svc-l8 run legacy --image=nginx:1.27-alpine
k -n svc-l8 run client --image=busybox:1.37 --command -- sleep 3600
wait_pod svc-l8 legacy
wait_pod svc-l8 client
