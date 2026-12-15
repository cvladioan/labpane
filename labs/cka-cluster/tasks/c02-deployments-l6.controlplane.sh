# items/c02-deployments.yaml l6
mkdir -p /opt/answers
rm -f /opt/answers/tracker-rev2.txt
fresh_ns audit
k -n audit create deployment tracker --image=nginx:1.27-alpine --replicas=1
wait_rollout audit deploy/tracker
k -n audit set image deploy/tracker nginx=httpd:2.4-alpine
wait_rollout audit deploy/tracker
k -n audit set image deploy/tracker nginx=nginx:1.28-alpine
wait_rollout audit deploy/tracker
