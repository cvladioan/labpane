# items/c04-coredns.yaml lab11
fresh_ns dns-policy
k -n dns-policy run nodeish --image=busybox:1.37 -- sleep 3600
wait_pod dns-policy nodeish
