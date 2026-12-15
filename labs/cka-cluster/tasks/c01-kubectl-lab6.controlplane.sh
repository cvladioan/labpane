# items/c01-kubectl.yaml lab6
fresh_ns kctl-sort
k -n kctl-sort create deployment trio --image=nginx:1.27-alpine --replicas=3
k -n kctl-sort create deployment tiny --image=nginx:1.27-alpine --replicas=1
k -n kctl-sort create deployment pair --image=nginx:1.27-alpine --replicas=2
rm -f /opt/answers/kctl-bysize.txt /opt/answers/kctl-after.txt
