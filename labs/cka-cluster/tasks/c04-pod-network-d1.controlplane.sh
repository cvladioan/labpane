# items/c04-pod-network.yaml d1
mkdir -p /opt/answers
rm -f /opt/answers/c04-cidrs.txt
fresh_ns net-cidr
k -n net-cidr create deployment fw-app --image=nginx:1.27-alpine --replicas=2
k -n net-cidr annotate deploy fw-app ticket=t-7611
k -n net-cidr run fw-client --image=busybox:1.37 -- sleep 3600
wait_rollout net-cidr deploy/fw-app
k -n net-cidr wait --for=condition=Ready pod/fw-client --timeout=90s
