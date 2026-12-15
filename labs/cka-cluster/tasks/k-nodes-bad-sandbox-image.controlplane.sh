# incidents/c06-nodes.yaml k-nodes-bad-sandbox-image
fresh_ns ops
k -n ops create deployment tracker --image=nginx:1.27-alpine --replicas=0
k -n ops annotate deployment tracker ticket=t-8812
sleep 20
k -n ops scale deployment tracker --replicas=2
