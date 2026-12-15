# incidents/c06-nodes.yaml k-nodes-typo-host-and-cordon
fresh_ns ops
k -n ops create deployment batcher --image=nginx:1.27-alpine --replicas=0
k -n ops annotate deployment batcher ticket=t-7341
k label node cka-worker labpane/ticket=t-7341 --overwrite
k cordon cka-worker
k -n ops scale deployment batcher --replicas=2
