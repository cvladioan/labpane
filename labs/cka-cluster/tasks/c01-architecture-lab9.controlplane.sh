# items/c01-architecture.yaml lab9
fresh_ns arch-mirror
k -n arch-mirror run client --image=busybox:1.37 -- sleep 3600
wait_pod arch-mirror client
