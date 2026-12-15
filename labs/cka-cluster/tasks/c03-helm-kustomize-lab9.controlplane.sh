# items/c03-helm-kustomize.yaml lab9
fresh_ns hlm-find-a hlm-find-b hlm-find-c
rm -f /opt/answers/ember-ns.txt /opt/answers/ember-chart.txt
helm install maple /opt/charts/webapp-1.0.0.tgz -n hlm-find-a
helm install birch /opt/charts/webapp-1.0.0.tgz -n hlm-find-b
helm install cedar /opt/charts/webapp-1.1.0.tgz -n hlm-find-c
helm install ember /opt/charts/webapp-1.1.0.tgz -n hlm-find-b --wait --timeout 50s
helm upgrade ember /opt/charts/webapp-1.1.0.tgz -n hlm-find-b --set image.tag=1.99-missing
