# incidents/c03-infra.yaml k-infra-kubelet-runtime-endpoint
f=/var/lib/kubelet/kubeadm-flags.env
if grep -q -- '--container-runtime-endpoint=' $f; then
  sed -i 's#--container-runtime-endpoint=[^ "]*#--container-runtime-endpoint=unix:///var/run/cri-dockerd.sock#' $f
else
  sed -i 's#^KUBELET_KUBEADM_ARGS="#&--container-runtime-endpoint=unix:///var/run/cri-dockerd.sock #' $f
fi
grep -q cri-dockerd $f
systemctl restart kubelet || true
