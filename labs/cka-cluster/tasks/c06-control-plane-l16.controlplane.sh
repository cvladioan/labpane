# items/c06-control-plane.yaml l16
fresh_ns cp-intake
sed -i 's#^\( *- --service-account-private-key-file=/etc/kubernetes/pki/\)sa\.key$#\1sa.kay#' /etc/kubernetes/manifests/kube-controller-manager.yaml
grep -q 'sa\.kay' /etc/kubernetes/manifests/kube-controller-manager.yaml
wait_for 60 bash -c '! crictl ps --name kube-controller-manager -q | grep -q .'
k -n cp-intake apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: intake
spec:
  replicas: 2
  selector:
    matchLabels:
      app: intake
  template:
    metadata:
      labels:
        app: intake
    spec:
      containers:
      - name: web
        image: nginx:1.27-alpine
        volumeMounts:
        - name: cfg
          mountPath: /etc/intake
      volumes:
      - name: cfg
        configMap:
          name: intake-cfg
YAML
