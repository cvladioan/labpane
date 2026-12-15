# items/c03-helm-kustomize.yaml lab8
fresh_ns hlm-cleanup
helm install alpha /opt/charts/webapp-1.0.0.tgz -n hlm-cleanup --wait --timeout 50s
helm install beta /opt/charts/webapp-1.0.0.tgz -n hlm-cleanup --wait --timeout 50s
