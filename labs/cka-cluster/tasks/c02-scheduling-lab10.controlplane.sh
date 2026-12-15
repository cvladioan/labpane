# items/c02-scheduling.yaml lab10
k delete priorityclass sched-polite sched-rush --ignore-not-found
fresh_ns sched-nopre
k -n sched-nopre create deployment nightly --image=nginx:1.27-alpine --replicas=1
wait_rollout sched-nopre deploy/nightly
