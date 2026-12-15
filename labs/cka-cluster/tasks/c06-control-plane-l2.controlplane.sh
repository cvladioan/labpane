# items/c06-control-plane.yaml l2
rm -f /opt/answers/sched-tail.txt
wait_for 60 bash -c 'crictl ps --name kube-scheduler -q | grep -q .'
