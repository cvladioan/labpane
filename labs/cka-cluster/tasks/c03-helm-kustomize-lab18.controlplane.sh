# items/c03-helm-kustomize.yaml lab18
fresh_ns hlm-conn
helm install gate /opt/charts/webapp-1.0.0.tgz -n hlm-conn --set replicaCount=2 --set service.port=8081 --wait --timeout 50s
k -n hlm-conn run caller --image=busybox:1.37 -- sleep 3600
k -n hlm-conn wait --for=condition=Ready pod/caller --timeout=90s
