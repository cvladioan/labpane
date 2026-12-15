# items/c03-rbac.yaml lab16
fresh_ns rbac-l16
k -n rbac-l16 create serviceaccount billing-sa
k -n rbac-l16 create rolebinding billing-broad --clusterrole=edit --serviceaccount=rbac-l16:billing-sa
k -n rbac-l16 create secret generic billing-keys --from-literal=API_KEY=k-91
cat <<'EOF' | k apply -f -
apiVersion: apps/v1
kind: Deployment
metadata:
  name: billing
  namespace: rbac-l16
spec:
  replicas: 1
  selector:
    matchLabels:
      app: billing
  template:
    metadata:
      labels:
        app: billing
    spec:
      serviceAccountName: billing-sa
      containers:
      - name: app
        image: nginx:1.27-alpine
        envFrom:
        - configMapRef:
            name: billing-config
        - secretRef:
            name: billing-keys
EOF
