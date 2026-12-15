# items/c02-scheduling.yaml lab17
rm -f /opt/answers/sched-pv-node.txt
k label node cka-worker labpane/zone=a --overwrite
fresh_ns sched-pvc
