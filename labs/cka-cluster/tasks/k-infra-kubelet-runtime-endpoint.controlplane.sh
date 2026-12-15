# incidents/c03-infra.yaml k-infra-kubelet-runtime-endpoint
fresh_ns infra-ke
k -n infra-ke create deployment ledger2 --image=nginx:1.27-alpine --replicas=2
k -n infra-ke patch deployment ledger2 -p '{"spec":{"template":{"spec":{"nodeSelector":{"kubernetes.io/hostname":"cka-worker"}}}}}'
k -n infra-ke annotate deployment ledger2 ticket=t-9301
