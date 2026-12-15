# incidents/c07-mixed.yaml k-mix-corefile-zone-typo
fresh_ns mx-inc-dns
k -n mx-inc-dns create deployment web --image=nginx:1.27-alpine --port=80
k -n mx-inc-dns expose deployment web --port=80
k -n mx-inc-dns run client --image=busybox:1.37 -- sleep 3600
wait_rollout mx-inc-dns deploy/web
wait_pod mx-inc-dns client
k -n kube-system get cm coredns -o jsonpath='{.data.Corefile}' > /tmp/mx-Corefile
sed -i 's/kubernetes cluster\.local/kubernetes cluster.locl/' /tmp/mx-Corefile
grep -q 'cluster\.locl' /tmp/mx-Corefile
k -n kube-system create cm coredns --from-file=Corefile=/tmp/mx-Corefile --dry-run=client -o yaml | k replace -f -
k -n kube-system rollout restart deploy/coredns
wait_for 50 bash -c '! kubectl -n mx-inc-dns exec client -- wget -qO- -T 2 http://web.mx-inc-dns.svc.cluster.local'
