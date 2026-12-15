# incidents/c06-nodes.yaml k-nodes-typo-host-and-cordon
fresh_ns ops
k -n ops create deployment batcher --image=nginx:1.27-alpine --replicas=2
k -n ops annotate deployment batcher ticket=t-7340
k label node cka-worker labpane/ticket=t-7340 --overwrite
k cordon cka-worker
