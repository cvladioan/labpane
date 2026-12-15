# incidents/c04-coredns.yaml k-dns-kubelet-cluster-dns
sed -i '/^clusterDNS:/{n;s/10\.96\.0\.10/10.96.0.53/}' /var/lib/kubelet/config.yaml
grep -q '10.96.0.53' /var/lib/kubelet/config.yaml
systemctl restart kubelet
sleep 5
