# items/c03-upgrade.yaml e4
fresh_ns upg-uncordon
k cordon cka-worker
k -n upg-uncordon create deployment nightly --image=nginx:1.27-alpine --replicas=2
k -n upg-uncordon annotate deployment nightly upg/ticket=u-208
