# items/c02-config.yaml lab4
fresh_ns cfg-files
k -n cfg-files create configmap app-files --from-literal=app.yaml='mode: fast' --from-literal=motd='welcome to cfg-files'
