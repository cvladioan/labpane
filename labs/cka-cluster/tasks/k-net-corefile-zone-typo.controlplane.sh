# incidents/c06-network.yaml k-net-corefile-zone-typo
fresh_ns net-inc3
k -n net-inc3 create deployment reports --image=nginx:1.27-alpine
k -n net-inc3 expose deployment reports --port=80
wait_rollout net-inc3 deploy/reports
k -n net-inc3 run client --image=busybox:1.37 --command -- sleep 7200
wait_pod net-inc3 client
k -n kube-system get cm coredns -o jsonpath='{.data.Corefile}' > /tmp/net-inc3-corefile
sed -i 's/kubernetes cluster\.local/kubernetes cluster.locl/' /tmp/net-inc3-corefile
grep -q 'cluster.locl' /tmp/net-inc3-corefile
k -n kube-system create configmap coredns --from-file=Corefile=/tmp/net-inc3-corefile --dry-run=client -o yaml | k -n kube-system replace -f -
k -n kube-system rollout restart deploy/coredns
k -n kube-system rollout status deploy/coredns --timeout=90s
