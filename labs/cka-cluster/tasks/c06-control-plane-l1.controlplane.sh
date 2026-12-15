# items/c06-control-plane.yaml l1
rm -f /opt/answers/sched-facts.txt /opt/answers/probe-node.txt
fresh_ns cp-facts
test -f /etc/kubernetes/manifests/kube-scheduler.yaml
