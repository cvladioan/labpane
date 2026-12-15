# items/c04-coredns.yaml lab6
fresh_ns dns-hosts
k -n dns-hosts run probe --image=busybox:1.37 -- sleep 3600
wait_pod dns-hosts probe
