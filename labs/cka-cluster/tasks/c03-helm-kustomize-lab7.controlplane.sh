# items/c03-helm-kustomize.yaml lab7
fresh_ns hlm-failed
helm install checkout /opt/charts/webapp-1.1.0.tgz -n hlm-failed --wait --timeout 50s
helm upgrade checkout /opt/charts/webapp-1.1.0.tgz -n hlm-failed --set image.tag=1.99-missing --wait --timeout 20s || true
