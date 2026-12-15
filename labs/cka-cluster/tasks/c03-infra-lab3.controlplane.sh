# items/c03-infra.yaml lab3
mkdir -p /opt/answers
printf 'net.bridge.bridge-nf-call-iptables = 0\nnet.ipv4.ipforward = 1\n' > /opt/answers/k8s-sysctl.conf
