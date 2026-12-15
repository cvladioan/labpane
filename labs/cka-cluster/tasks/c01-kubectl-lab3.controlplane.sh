# items/c01-kubectl.yaml lab3
CF=/root/kctl-ctx.kubeconfig
cp /etc/kubernetes/admin.conf $CF
CL=$(kubectl --kubeconfig $CF config view -o jsonpath='{.clusters[0].name}')
US=$(kubectl --kubeconfig $CF config view -o jsonpath='{.users[0].name}')
for n in dev stage prod; do
  kubectl --kubeconfig $CF config set-context kctl-$n --cluster=$CL --user=$US --namespace=kctl-$n
done
kubectl --kubeconfig $CF config use-context kctl-dev
