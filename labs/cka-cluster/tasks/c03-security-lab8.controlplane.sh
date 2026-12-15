# items/c03-security.yaml lab8
fresh_ns sec-lab8
k -n sec-lab8 create serviceaccount ci-runner
mkdir -p /opt/answers
rm -f /opt/answers/sec-ci-token.txt /opt/answers/sec-token-payload.json /opt/answers/sec-token-aud.txt /opt/answers/sec-token-life.txt
