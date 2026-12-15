# incidents/c01-kubectl.yaml k-kctl-ci-kubeconfig
fresh_ns kctl-ci
CF=/root/kctl-ci.kubeconfig
cp /etc/kubernetes/admin.conf $CF
CL=$(kubectl --kubeconfig $CF config view -o jsonpath='{.clusters[0].name}')
US=$(kubectl --kubeconfig $CF config view -o jsonpath='{.users[0].name}')
OLD=$(kubectl --kubeconfig $CF config current-context)
kubectl --kubeconfig $CF config set-context ci-deploy --cluster=${CL}-prod --user=$US --namespace=kctl-ci
kubectl --kubeconfig $CF config delete-context $OLD
kubectl --kubeconfig $CF config set current-context ci-deplyo
