# items/c06-monitoring.yaml lab2
rm -f /opt/answers/mon-free-cpu.txt
mkdir -p /var/lib/labpane-expect
a=$(kubectl get node cka-worker -o jsonpath='{.status.allocatable.cpu}')
case "$a" in *m) am=${a%m};; *) am=$((a*1000));; esac
q=$(kubectl describe node cka-worker | awk '/^  cpu /{print $2}')
case "$q" in *m) qm=${q%m};; *) qm=$((q*1000));; esac
echo $((am-qm)) > /var/lib/labpane-expect/mon-free-cpu
