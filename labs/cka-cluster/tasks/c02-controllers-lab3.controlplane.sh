# items/c02-controllers.yaml lab3
rm -f /opt/answers/ctl-pi-pods.txt
fresh_ns ctl-lab3
k -n ctl-lab3 create configmap batch-conf --from-literal=rounds=7
