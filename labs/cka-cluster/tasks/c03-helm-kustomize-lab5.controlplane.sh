# items/c03-helm-kustomize.yaml lab5
fresh_ns hlm-inspect
rm -f /opt/answers/orbit-values.yaml /opt/answers/orbit-manifest.yaml
helm install orbit /opt/charts/webapp-1.0.0.tgz -n hlm-inspect --set replicaCount=2 --set service.port=8081 --wait --timeout 50s
