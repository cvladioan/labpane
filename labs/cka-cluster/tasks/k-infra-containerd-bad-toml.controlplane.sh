# incidents/c03-infra.yaml k-infra-containerd-bad-toml
fresh_ns infra-toml
k -n infra-toml create deployment ledger --image=nginx:1.27-alpine --replicas=2
k -n infra-toml patch deployment ledger -p '{"spec":{"template":{"spec":{"nodeSelector":{"kubernetes.io/hostname":"cka-worker"}}}}}'
k -n infra-toml annotate deployment ledger ticket=t-9255
