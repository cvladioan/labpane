# items/c03-infra.yaml lab3
mkdir -p /opt/answers/node-prep
rm -f /opt/answers/node-prep/module.txt
printf 'net.bridge.bridge-nf-call-iptables = 0\nnet.ipv4.ipforward = 1\n' > /opt/answers/node-prep/sysctl.conf
printf 'overlay\n' > /opt/answers/node-prep/modules.conf
