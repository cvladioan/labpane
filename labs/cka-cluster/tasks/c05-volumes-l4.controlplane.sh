# items/c05-volumes.yaml l4
fresh_ns volcfg
k -n volcfg create configmap site-html --from-literal=index.html='<h1>labpane volumes</h1>'
k -n volcfg create secret generic site-creds --from-literal=user=admin --from-literal=pass=s3cret
