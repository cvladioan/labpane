# items/c06-nodes.yaml lab11
sed -i '/^maxPods:/d' /var/lib/kubelet/config.yaml
echo 'maxPods: 3' >> /var/lib/kubelet/config.yaml
systemctl restart kubelet
sleep 20
