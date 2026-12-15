# items/c06-monitoring.yaml lab8
rm -f /opt/answers/mon-alloc-cpu.txt /opt/answers/mon-alloc-mem.txt
mkdir -p /var/lib/labpane-expect
kubectl get node cka-worker -o jsonpath='{.status.allocatable.cpu}' > /var/lib/labpane-expect/mon-alloc-cpu
kubectl get node cka-worker -o jsonpath='{.status.allocatable.memory}' > /var/lib/labpane-expect/mon-alloc-mem
