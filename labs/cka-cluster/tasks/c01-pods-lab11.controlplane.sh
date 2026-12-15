# items/c01-pods.yaml lab11
fresh_ns pods-dbg
k -n pods-dbg run locked --image=nginx:1.27-alpine
wait_pod pods-dbg locked
