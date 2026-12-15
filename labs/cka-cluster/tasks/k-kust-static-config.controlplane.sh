# incidents/c03-helm-kustomize.yaml k-kust-static-config
fresh_ns inc-kust-cfg
rm -rf /root/kustomize/inc-cfg
mkdir -p /root/kustomize/inc-cfg
cd /root/kustomize/inc-cfg
cat > deployment.yaml <<'EOF'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
spec:
  replicas: 1
  selector:
    matchLabels:
      app: web
  template:
    metadata:
      labels:
        app: web
    spec:
      containers:
      - name: web
        image: busybox:1.37
        command: ["sh", "-c", "echo MODE=$MODE; sleep 3600"]
        envFrom:
        - configMapRef:
            name: appcfg
EOF
cat > kustomization.yaml <<'EOF'
resources:
- deployment.yaml
namespace: inc-kust-cfg
configMapGenerator:
- name: appcfg
  literals:
  - mode=slow
  options:
    disableNameSuffixHash: true
EOF
k apply -k /root/kustomize/inc-cfg
wait_rollout inc-kust-cfg deploy/web
k -n inc-kust-cfg annotate deploy web ticket=t-9902
sed -i 's/mode=slow/mode=fast/' kustomization.yaml
k apply -k /root/kustomize/inc-cfg
