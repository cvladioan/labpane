# incidents/c07-exam-skills.yaml k-exam-stale-context-namespace
fresh_ns exam-ops exam-ops-old
k -n exam-ops create deployment pager --image=httpd:2.4-alpine --replicas=2
k -n exam-ops rollout status deploy/pager --timeout=90s
cp /etc/kubernetes/admin.conf /root/ops.conf
kubectl --kubeconfig /root/ops.conf config set-context ops-legacy --cluster=cka --user=kubernetes-admin --namespace=exam-ops-old
kubectl --kubeconfig /root/ops.conf config set-context ops --cluster=cka --user=kubernetes-admin --namespace=exam-ops
kubectl --kubeconfig /root/ops.conf config use-context ops-legacy
