# incidents/c03-extensions.yaml k-ext-crictl-wrong-socket
sed -i 's#unix:///[^[:space:]]*#unix:///run/cri-dockerd.sock#g' /etc/crictl.yaml
