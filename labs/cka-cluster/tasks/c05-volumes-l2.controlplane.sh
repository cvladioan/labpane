# items/c05-volumes.yaml l2
fresh_ns volmem
k -n volmem create configmap cache-conf --from-literal=limits.conf='max=64'
