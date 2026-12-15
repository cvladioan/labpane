# items/c03-rbac.yaml lab11
rm -rf /opt/answers/rbac-l11
mkdir -p /opt/answers/rbac-l11
k delete csr rbac-l11-wen --ignore-not-found
openssl genrsa -out /opt/answers/rbac-l11/wen.key 2048
openssl req -new -key /opt/answers/rbac-l11/wen.key -out /opt/answers/rbac-l11/wen.csr -subj "/CN=rbac-l11-wen"
