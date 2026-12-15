# incidents/c03-upgrade.yaml k-upgrade-kubelet-runtime-endpoint
grep -q 'containerd/containerd.sock' /var/lib/kubelet/kubeadm-flags.env
sed -i 's#containerd/containerd\.sock#containerd/containerd-old.sock#' /var/lib/kubelet/kubeadm-flags.env
systemctl restart kubelet || true
