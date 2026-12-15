# items/c01-pods.yaml lab16
fresh_ns pods-feed
k -n pods-feed run client --image=busybox:1.37 -- sleep 3600
wait_pod pods-feed client
