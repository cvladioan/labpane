# incidents/c03-ha.yaml k-ha-worker-kubelet-endpoint
sed -i -E 's#(server: https://)[^:/]+:#\1cka-control-plan:#' /etc/kubernetes/kubelet.conf
grep -q 'cka-control-plan:' /etc/kubernetes/kubelet.conf
systemctl restart kubelet
