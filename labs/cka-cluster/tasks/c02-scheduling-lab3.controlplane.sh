# items/c02-scheduling.yaml lab3
fresh_ns sched-tol
k taint node cka-worker zone=blue:NoSchedule --overwrite
k -n sched-tol create deployment edge --image=nginx:1.27-alpine --replicas=2
