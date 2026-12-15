# incidents/c03-helm-kustomize.yaml k-helm-values-reset
fresh_ns inc-helm-reset
helm install storefront /opt/charts/webapp-1.0.0.tgz -n inc-helm-reset --set replicaCount=3 --set service.type=NodePort --wait --timeout 50s
helm upgrade storefront /opt/charts/webapp-1.1.0.tgz -n inc-helm-reset --wait --timeout 50s
