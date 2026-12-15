# items/c03-security.yaml lab8
fresh_ns sec-lab8
k -n sec-lab8 create serviceaccount ci-runner
mkdir -p /opt/answers
rm -f /opt/answers/sec-ci-token.txt
