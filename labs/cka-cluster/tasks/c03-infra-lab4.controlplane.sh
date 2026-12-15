# items/c03-infra.yaml lab4
mkdir -p /opt/answers/node-prep-fwd
rm -f /opt/answers/node-prep-fwd/culprit.txt
printf 'net.ipv4.ip_forward = 1\n' > /opt/answers/node-prep-fwd/90-k8s.conf
printf 'net.ipv4.conf.all.rp_filter = 1\nnet.ipv4.ip_forward = 0\n' > /opt/answers/node-prep-fwd/98-hardening.conf
