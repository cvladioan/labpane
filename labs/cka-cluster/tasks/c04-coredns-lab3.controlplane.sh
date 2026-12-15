# items/c04-coredns.yaml lab3
fresh_ns dns-conf
k -n dns-conf run fetcher --image=busybox:1.37 -- sleep 3600
wait_pod dns-conf fetcher
