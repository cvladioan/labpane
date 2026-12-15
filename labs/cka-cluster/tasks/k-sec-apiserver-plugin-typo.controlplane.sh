# incidents/c03-security.yaml k-sec-apiserver-plugin-typo
rm -f /root/sec-i3-notes.txt
sed -i 's/\(--enable-admission-plugins=NodeRestriction\)$/\1,ResourceQuotas/' /etc/kubernetes/manifests/kube-apiserver.yaml
grep -q ResourceQuotas /etc/kubernetes/manifests/kube-apiserver.yaml
