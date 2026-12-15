# incidents/c01-architecture.yaml k-arch-coredns-zero
fresh_ns arch-dns
k -n arch-dns run probe --image=busybox:1.37 --annotations=ticket=t-7408 -- sleep 3600
wait_pod arch-dns probe
k -n kube-system scale deployment coredns --replicas=0
wait_for 60 bash -c '[ -z "$(kubectl -n kube-system get pods -l k8s-app=kube-dns -o name)" ]'
