# items/c05-volumes.yaml l15
fresh_ns volapp
k -n volapp create configmap portal-html --from-literal=index.html='portal v2'
k -n volapp create secret generic portal-key --from-literal=token=s3cret
