# items/c01-kubectl.yaml lab4
fresh_ns kctl-work
k -n kctl-work create deployment desk --image=nginx:1.27-alpine --replicas=2
k -n kctl-work run hello --image=nginx:1.27-alpine
wait_rollout kctl-work deploy/desk
wait_pod kctl-work hello
cp /etc/kubernetes/admin.conf /root/kctl-work.kubeconfig
rm -f /opt/answers/kctl-work-pods.txt
