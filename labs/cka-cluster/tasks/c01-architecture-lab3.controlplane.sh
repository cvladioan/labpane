# items/c01-architecture.yaml lab3
mkdir -p /opt/answers
rm -f /opt/answers/arch-trace.txt
fresh_ns arch-trace
k -n arch-trace run tracer --image=nginx:1.27-alpine --overrides='{"spec":{"nodeSelector":{"kubernetes.io/hostname":"cka-worker"}}}'
wait_pod arch-trace tracer
