# incidents/c01-architecture.yaml k-arch-worker-cordoned
fresh_ns arch-cordon
k -n arch-cordon create deployment ledger-web --image=nginx:1.27-alpine --replicas=1
wait_rollout arch-cordon deploy/ledger-web
k -n arch-cordon annotate deployment ledger-web ticket=t-7519
k cordon cka-worker
k -n arch-cordon scale deployment ledger-web --replicas=3
