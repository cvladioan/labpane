# incidents/c03-ha.yaml k-ha-ci-kubeconfig-san
cp /etc/kubernetes/admin.conf /root/ha-ci.kubeconfig
sed -i 's#server: https://.*#server: https://127.0.0.2:6443#' /root/ha-ci.kubeconfig
chmod 600 /root/ha-ci.kubeconfig
