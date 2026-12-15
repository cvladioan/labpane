# incidents/c04-pod-network.yaml k-net-proxy-bad-bindaddr
k -n kube-system annotate ds kube-proxy labpane-ticket=t-7201 --overwrite
k -n kube-system get cm kube-proxy -o yaml | sed -E 's/^( *)bindAddress: .*/\1bindAddress: 999.0.0.1/' | k replace -f -
k -n kube-system delete pod -l k8s-app=kube-proxy --wait=false
wait_for 90 bash -c '[ "$(kubectl -n kube-system get ds kube-proxy -o jsonpath={.status.numberReady})" != "2" ]'
