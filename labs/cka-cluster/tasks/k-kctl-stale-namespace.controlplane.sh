# incidents/c01-kubectl.yaml k-kctl-stale-namespace
fresh_ns kctl-inc-pay kctl-inc-old
CF=/root/kctl-ops.kubeconfig
cp /etc/kubernetes/admin.conf $CF
CL=$(kubectl --kubeconfig $CF config view -o jsonpath='{.clusters[0].name}')
US=$(kubectl --kubeconfig $CF config view -o jsonpath='{.users[0].name}')
kubectl --kubeconfig $CF config set-context ops --cluster=$CL --user=$US --namespace=kctl-inc-old
kubectl --kubeconfig $CF config use-context ops
cat > /root/kctl-ledger.yaml <<'EOF'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: ledger
  labels:
    app: ledger
spec:
  replicas: 2
  selector:
    matchLabels:
      app: ledger
  template:
    metadata:
      labels:
        app: ledger
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
EOF
kubectl --kubeconfig $CF apply -f /root/kctl-ledger.yaml
wait_rollout kctl-inc-old deploy/ledger
