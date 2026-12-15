# items/c02-scheduling.yaml lab4
fresh_ns sched-exec
k -n sched-exec create deployment auditd --image=nginx:1.27-alpine --replicas=2
wait_rollout sched-exec deploy/auditd
