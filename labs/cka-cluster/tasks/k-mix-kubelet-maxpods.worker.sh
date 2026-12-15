# incidents/c07-mixed.yaml k-mix-kubelet-maxpods
f=/var/lib/kubelet/config.yaml
sed -i '/^maxPods:/d' $f
echo 'maxPods: 2' >> $f
systemctl restart kubelet
