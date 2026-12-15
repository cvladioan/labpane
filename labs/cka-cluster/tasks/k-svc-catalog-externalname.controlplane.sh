# incidents/c04-services.yaml k-svc-catalog-externalname
fresh_ns svcinc-catalog
k -n svcinc-catalog create deployment catalog --image=nginx:1.27-alpine --replicas=2
k -n svcinc-catalog annotate deploy catalog ticket=t-3305
k -n svcinc-catalog create service externalname catalog --external-name=catalog-old.decommissioned.example
k -n svcinc-catalog run client --image=busybox:1.37 --command -- sleep 3600
wait_rollout svcinc-catalog deploy/catalog
wait_pod svcinc-catalog client
