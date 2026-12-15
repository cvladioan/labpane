# items/c04-pod-network.yaml d7
mkdir -p /opt/answers /var/lib/labpane-c04
rm -f /opt/answers/c04-nodecidr.txt
for n in cka-control-plane cka-worker; do
  echo "$n $(k get node $n -o jsonpath='{.spec.podCIDR}')" > /var/lib/labpane-c04/nodecidr-$n
done
