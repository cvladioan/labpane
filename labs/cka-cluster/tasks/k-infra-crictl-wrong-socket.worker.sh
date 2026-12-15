# incidents/c03-infra.yaml k-infra-crictl-wrong-socket
printf 'runtime-endpoint: unix:///var/run/cri-dockerd.sock\nimage-endpoint: unix:///var/run/cri-dockerd.sock\ntimeout: 5\n' > /etc/crictl.yaml
