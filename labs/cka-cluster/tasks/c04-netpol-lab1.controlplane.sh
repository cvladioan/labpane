# items/c04-netpol.yaml lab1
fresh_ns np-lock
k -n np-lock run web --image=nginx:1.27-alpine --port=80 -l app=web
k -n np-lock expose pod web --port=80
k -n np-lock run client --image=busybox:1.37 -l role=client -- sleep 3600
wait_pod np-lock web
wait_pod np-lock client
