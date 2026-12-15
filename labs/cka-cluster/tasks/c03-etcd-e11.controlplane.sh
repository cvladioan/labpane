# items/c03-etcd.yaml e11
rm -f /opt/answers/e11-raw.txt /opt/answers/e11-verdict.txt
fresh_ns e11-vault
k -n e11-vault create secret generic api-token --from-literal=token=tok-9f3a-lab
