# incidents/c01-architecture.yaml k-arch-worker-kubelet-down
fresh_ns arch-edge
k -n arch-edge create deployment edge-cache --image=nginx:1.27-alpine --replicas=2
k -n arch-edge patch deployment edge-cache -p '{"spec":{"template":{"spec":{"nodeSelector":{"kubernetes.io/hostname":"cka-worker"}}}}}'
k -n arch-edge annotate deployment edge-cache ticket=t-7655
