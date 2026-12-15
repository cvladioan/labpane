# incidents/c03-infra.yaml k-infra-kubelet-dropin-config-path
fresh_ns infra-dp
k -n infra-dp create deployment pager --image=nginx:1.27-alpine --replicas=2
k -n infra-dp patch deployment pager -p '{"spec":{"template":{"spec":{"nodeSelector":{"kubernetes.io/hostname":"cka-worker"}}}}}'
k -n infra-dp annotate deployment pager ticket=t-7714
wait_rollout infra-dp deploy/pager
