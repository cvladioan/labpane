# items/c06-control-plane.yaml l15
fresh_ns cp-obs
rm -f /opt/answers/obs-sched-tail.txt
k -n kube-system delete role cp-pod-logs --ignore-not-found
k -n kube-system delete rolebinding log-reader-bind --ignore-not-found
