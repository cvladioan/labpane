# items/c02-config.yaml lab9
fresh_ns cfg-sub
k -n cfg-sub create configmap landing --from-literal=index.html='<h1>cfg-sub landing</h1>'
