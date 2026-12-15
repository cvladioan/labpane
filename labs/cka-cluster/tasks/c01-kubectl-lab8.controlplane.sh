# items/c01-kubectl.yaml lab8
fresh_ns kctl-fs
k -n kctl-fs run fs-ok-1 --image=nginx:1.27-alpine
k -n kctl-fs run fs-ok-2 --image=nginx:1.27-alpine
k -n kctl-fs run fs-stuck-1 --image=nginx:1.27-alpine --overrides='{"spec":{"nodeSelector":{"kctl-none":"x"}}}'
k -n kctl-fs run fs-stuck-2 --image=nginx:1.27-alpine --overrides='{"spec":{"nodeSelector":{"kctl-none":"x"}}}'
wait_pod kctl-fs fs-ok-1
wait_pod kctl-fs fs-ok-2
rm -f /opt/answers/kctl-notrunning.txt
