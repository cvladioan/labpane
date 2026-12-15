# incidents/c01-kubectl.yaml k-kctl-stale-namespace
fresh_ns kctl-inc-bill kctl-inc-legacy
CF=/root/kctl-finops.kubeconfig
cp /etc/kubernetes/admin.conf $CF
CL=$(kubectl --kubeconfig $CF config view -o jsonpath='{.clusters[0].name}')
US=$(kubectl --kubeconfig $CF config view -o jsonpath='{.users[0].name}')
kubectl --kubeconfig $CF config set-context finops --cluster=$CL --user=$US --namespace=kctl-inc-legacy
kubectl --kubeconfig $CF config use-context finops
cat > /root/kctl-invoice.yaml <<'EOF'
apiVersion: batch/v1
kind: CronJob
metadata:
  name: invoice-run
spec:
  schedule: "15 4 * * *"
  jobTemplate:
    spec:
      template:
        spec:
          restartPolicy: OnFailure
          containers:
          - name: invoice
            image: busybox:1.37
            command: ["echo", "invoice"]
EOF
kubectl --kubeconfig $CF apply -f /root/kctl-invoice.yaml
