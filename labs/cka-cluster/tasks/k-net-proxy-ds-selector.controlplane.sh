# incidents/c04-pod-network.yaml k-net-proxy-ds-selector
fresh_ns net-newsvc
k -n kube-system annotate ds kube-proxy labpane-ticket=t-7305 --overwrite
k -n kube-system patch ds kube-proxy -p '{"spec":{"template":{"spec":{"nodeSelector":{"kubernetes.io/os":"windows"}}}}}'
wait_for 90 bash -c '[ -z "$(kubectl -n kube-system get pod -l k8s-app=kube-proxy -o name)" ]'
k -n net-newsvc create deployment vault --image=nginx:1.27-alpine
k -n net-newsvc expose deployment vault --port=80
k -n net-newsvc run probe --image=busybox:1.37 -- sleep 3600
wait_rollout net-newsvc deploy/vault
k -n net-newsvc wait --for=condition=Ready pod/probe --timeout=90s
