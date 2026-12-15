# items/c04-coredns.yaml lab10
fresh_ns dns-xns-app dns-xns-data
rm -f /opt/answers/dns-catalog.txt /opt/answers/dns-catalog-name.txt
k -n dns-xns-data create deployment catalog --image=httpd:2.4-alpine
k -n dns-xns-data expose deployment catalog --port=80
k -n dns-xns-app run client --image=busybox:1.37 -- sleep 3600
wait_rollout dns-xns-data deploy/catalog
wait_pod dns-xns-app client
