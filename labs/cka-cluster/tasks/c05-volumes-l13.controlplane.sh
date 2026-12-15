# items/c05-volumes.yaml l13
fresh_ns volproj
k -n volproj create configmap proj-cfg --from-literal=app.properties='mode=prod'
k -n volproj create secret generic proj-sec --from-literal=token=abc123
