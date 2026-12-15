# incidents/c03-ha.yaml k-ha-ci-kubeconfig-port
cp /etc/kubernetes/admin.conf /root/ha-ci.kubeconfig
sed -i 's#\(server: https://[^ ]*:\)[0-9]*#\16444#' /root/ha-ci.kubeconfig
chmod 600 /root/ha-ci.kubeconfig
