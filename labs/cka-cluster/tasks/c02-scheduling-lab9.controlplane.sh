# items/c02-scheduling.yaml lab9
k delete priorityclass sched-launch --ignore-not-found
fresh_ns sched-prio
k -n sched-prio create deployment billing --image=nginx:1.27-alpine --replicas=2
wait_rollout sched-prio deploy/billing
