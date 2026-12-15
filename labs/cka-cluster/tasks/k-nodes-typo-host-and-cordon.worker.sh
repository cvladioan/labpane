# incidents/c06-nodes.yaml k-nodes-typo-host-and-cordon
sed -i 's#\(server: https://[^:]*\):#\1x:#' /etc/kubernetes/kubelet.conf
systemctl restart kubelet
