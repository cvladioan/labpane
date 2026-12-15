# items/c01-kubectl.yaml lab11
fresh_ns kctl-fix
k -n kctl-fix run report --image=busybox:1.37 --labels=app=report -- sleep 3600
k -n kctl-fix run keeper --image=nginx:1.27-alpine --labels=app=keeper
wait_pod kctl-fix report
wait_pod kctl-fix keeper
