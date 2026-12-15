# incidents/c03-infra.yaml k-infra-cgroup-mismatch
fresh_ns infra-cg
k -n infra-cg create deployment meter --image=nginx:1.27-alpine --replicas=2
k -n infra-cg patch deployment meter -p '{"spec":{"template":{"spec":{"nodeSelector":{"kubernetes.io/hostname":"cka-worker"}}}}}'
k -n infra-cg annotate deployment meter ticket=t-9140
