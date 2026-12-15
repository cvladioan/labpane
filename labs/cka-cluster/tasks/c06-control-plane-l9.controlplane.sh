# items/c06-control-plane.yaml l9
rm -f /opt/answers/leaders.txt
wait_for 60 kubectl -n kube-system get lease kube-scheduler
