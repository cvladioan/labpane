# items/c02-scheduling.yaml lab18
fresh_ns sched-pool
k -n sched-pool run probe --image=busybox:1.37 -- sleep 3600
wait_pod sched-pool probe
