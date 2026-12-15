# incidents/c03-infra.yaml k-infra-kubelet-cgroup-driver
fresh_ns infra-kc
k -n infra-kc create deployment gauge --image=nginx:1.27-alpine --replicas=2
k -n infra-kc patch deployment gauge -p '{"spec":{"template":{"spec":{"nodeSelector":{"kubernetes.io/hostname":"cka-worker"}}}}}'
k -n infra-kc annotate deployment gauge ticket=t-9302
