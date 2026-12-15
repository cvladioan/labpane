# items/c04-services.yaml lab17
fresh_ns svc-l17
k -n svc-l17 run client --image=busybox:1.37 --command -- sleep 3600
wait_pod svc-l17 client
