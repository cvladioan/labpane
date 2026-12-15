# items/c03-infra.yaml lab10
f=/var/lib/kubelet/config.yaml
sed -i '/^maxPods:/d' $f
systemctl restart kubelet
