# items/c03-security.yaml lab15
mkdir -p /opt/answers
grep -q -- '--enable-admission-plugins=NodeRestriction' /etc/kubernetes/manifests/kube-apiserver.yaml
