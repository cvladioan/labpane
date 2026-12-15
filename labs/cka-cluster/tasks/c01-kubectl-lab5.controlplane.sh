# items/c01-kubectl.yaml lab5
fresh_ns kctl-jp
k -n kctl-jp create deployment gamma --image=redis:7-alpine
k -n kctl-jp create deployment alpha --image=nginx:1.27-alpine --replicas=2
k -n kctl-jp create deployment beta --image=httpd:2.4-alpine
k -n kctl-jp create deployment delta --image=nginx:1.27-alpine
k -n kctl-jp create deployment epsilon --image=nginx:1.27-alpine
rm -f /opt/answers/kctl-stale.txt /opt/answers/kctl-images.txt
