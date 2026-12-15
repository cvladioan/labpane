# items/c01-pods.yaml lab12
fresh_ns pods-meta
k -n pods-meta run cache --image=redis:7-alpine --labels=app=cache,tier=back,stage=beta
