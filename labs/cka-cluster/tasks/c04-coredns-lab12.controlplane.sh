# items/c04-coredns.yaml lab12
rm -f /opt/answers/dns-endpoints.txt
k -n kube-system rollout status deploy/coredns --timeout=60s
