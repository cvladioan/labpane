# items/c04-services.yaml lab13
rm -f /opt/answers/svc-l13-pod.txt
fresh_ns svc-l13
k -n svc-l13 run web-a --image=nginx:1.27-alpine --labels=app=web
k -n svc-l13 run web-b --image=nginx:1.27-alpine --labels=app=web
k -n svc-l13 run web-c --image=nginx:1.27-alpine --labels=app=wbe
k -n svc-l13 create service clusterip web --tcp=80:80
k -n svc-l13 run client --image=busybox:1.37 --command -- sleep 3600
wait_pod svc-l13 web-a
wait_pod svc-l13 web-b
wait_pod svc-l13 web-c
wait_pod svc-l13 client
