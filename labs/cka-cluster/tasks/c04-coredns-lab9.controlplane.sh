# items/c04-coredns.yaml lab9
fresh_ns dns-srv
k -n dns-srv create deployment queue --image=nginx:1.27-alpine
k -n dns-srv expose deployment queue --port=5672 --target-port=80
k -n dns-srv run probe --image=busybox:1.37 -- sleep 3600
wait_rollout dns-srv deploy/queue
wait_pod dns-srv probe
