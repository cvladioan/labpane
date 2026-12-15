# incidents/c01-kubectl.yaml k-kctl-removed-apiversions
fresh_ns kctl-inc-rel
mkdir -p /root/kctl-release
cat > /root/kctl-release/web-deploy.yaml <<'EOF'
apiVersion: apps/v1beta2
kind: Deployment
metadata:
  name: web
  namespace: kctl-inc-rel
spec:
  replicas: 2
  selector:
    matchLabels:
      app: web
  template:
    metadata:
      labels:
        app: web
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
EOF
cat > /root/kctl-release/web-pdb.yaml <<'EOF'
apiVersion: policy/v1beta1
kind: PodDisruptionBudget
metadata:
  name: web-pdb
  namespace: kctl-inc-rel
spec:
  minAvailable: 1
  selector:
    matchLabels:
      app: web
EOF
cat > /root/kctl-release/web-cron.yaml <<'EOF'
apiVersion: batch/v1beta1
kind: CronJob
metadata:
  name: web-clean
  namespace: kctl-inc-rel
spec:
  schedule: "0 3 * * *"
  jobTemplate:
    spec:
      template:
        spec:
          restartPolicy: OnFailure
          containers:
          - name: clean
            image: busybox:1.37
            command: ["echo", "clean"]
EOF
