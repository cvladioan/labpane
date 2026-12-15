# items/c04-services.yaml lab3
rm -f /opt/answers/svc-l3-external-ip.txt
fresh_ns svc-l3
k -n svc-l3 create deployment storefront --image=nginx:1.27-alpine --replicas=2
k -n svc-l3 expose deployment storefront --port=80 --target-port=8000
k -n svc-l3 annotate svc storefront ticket=t-303
k -n svc-l3 run client --image=busybox:1.37 --command -- sleep 3600
wait_rollout svc-l3 deploy/storefront
wait_pod svc-l3 client
