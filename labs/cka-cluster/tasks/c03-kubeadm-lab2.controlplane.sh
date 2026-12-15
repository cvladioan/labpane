# items/c03-kubeadm.yaml lab2
mkdir -p /opt/answers
rm -f /opt/answers/c03-join.txt
for s in $(kubectl -n kube-system get secret --field-selector type=bootstrap.kubernetes.io/token -o jsonpath='{range .items[*]}{.metadata.name}{"="}{.data.description}{"\n"}{end}' | grep '=YzAzLWpvaW4td29ya2Vycw==$' | cut -d= -f1 || true); do
  kubectl -n kube-system delete secret "$s"
done
