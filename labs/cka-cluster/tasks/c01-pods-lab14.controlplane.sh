# items/c01-pods.yaml lab14
fresh_ns pods-probe
rm -f /opt/answers/pods-web.txt
k -n pods-probe run web --image=nginx:1.27-alpine --labels=app=web
k -n pods-probe expose pod web --port=80 --name=web
wait_pod pods-probe web
