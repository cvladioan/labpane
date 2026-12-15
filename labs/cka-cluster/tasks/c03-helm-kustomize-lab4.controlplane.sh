# items/c03-helm-kustomize.yaml lab4
fresh_ns hlm-rollback
helm install ledger /opt/charts/webapp-1.0.0.tgz -n hlm-rollback --wait --timeout 50s
helm upgrade ledger /opt/charts/webapp-1.1.0.tgz -n hlm-rollback --set image.tag=1.28-alpine --wait --timeout 50s
helm upgrade ledger /opt/charts/webapp-1.1.0.tgz -n hlm-rollback --set image.tag=1.99-missing
