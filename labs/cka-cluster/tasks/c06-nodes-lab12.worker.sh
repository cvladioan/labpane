# items/c06-nodes.yaml lab12
sed -i 's/^- 10\.96\.0\.10$/- 10.96.0.99/' /var/lib/kubelet/config.yaml
systemctl restart kubelet
