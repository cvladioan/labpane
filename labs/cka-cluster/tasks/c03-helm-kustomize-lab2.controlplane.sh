# items/c03-helm-kustomize.yaml lab2
fresh_ns hlm-upgrade
helm install portal /opt/charts/webapp-1.0.0.tgz -n hlm-upgrade --set replicaCount=3 --wait --timeout 50s
