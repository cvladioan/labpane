# incidents/c03-kubeadm.yaml k-kubeadm-kubelet-clientca-path
sed -i 's#^\( *clientCAFile:\).*#\1 /etc/kubernetes/pki/ca-bundle.crt#' /var/lib/kubelet/config.yaml
grep -q 'ca-bundle.crt' /var/lib/kubelet/config.yaml
systemctl restart kubelet || true
