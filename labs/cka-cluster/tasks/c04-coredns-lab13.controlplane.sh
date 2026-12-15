# items/c04-coredns.yaml lab13
fresh_ns dns-ndots
k -n dns-ndots create deployment fetch --image=busybox:1.37 -- sleep 3600
k -n dns-ndots annotate deployment fetch ticket=t-4410
wait_rollout dns-ndots deploy/fetch
