# incidents/c03-helm-kustomize.yaml k-helm-ignored-key
fresh_ns inc-helm-key
helm install catalog /opt/charts/webapp-1.1.0.tgz -n inc-helm-key --set service.type=NodePort --wait --timeout 50s
helm upgrade catalog /opt/charts/webapp-1.1.0.tgz -n inc-helm-key --reuse-values --set replicas=4 --wait --timeout 50s
