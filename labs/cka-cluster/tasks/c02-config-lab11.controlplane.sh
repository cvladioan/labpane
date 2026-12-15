# items/c02-config.yaml lab11
fresh_ns cfg-mode
k -n cfg-mode create secret generic sign-keys --from-literal=private=PRIVATE-KEY-ALPHA --from-literal=public=PUBLIC-KEY-ALPHA
