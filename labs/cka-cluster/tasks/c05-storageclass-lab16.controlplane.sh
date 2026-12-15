# items/c05-storageclass.yaml lab16
fresh_ns scl-rbac
kubectl delete sc scl-bot-made --ignore-not-found
kubectl delete clusterrolebinding scl-class-admin --ignore-not-found
kubectl delete clusterrole scl-class-admin --ignore-not-found
