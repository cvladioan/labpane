# incidents/c01-architecture.yaml k-arch-worker-kubelet-down
cp /var/lib/kubelet/config.yaml /root/kubelet-config.yaml.orig
sed -i 's#^\( *clientCAFile:\).*#\1 /etc/kubernetes/pki/ca-bundle.crt#' /var/lib/kubelet/config.yaml
systemctl restart kubelet || true
