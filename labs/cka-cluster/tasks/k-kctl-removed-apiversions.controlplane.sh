# incidents/c01-kubectl.yaml k-kctl-removed-apiversions
fresh_ns kctl-inc-rel
mkdir -p /root/kctl-release
cat > /root/kctl-release/api-deploy.yaml <<'EOF'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api
  namespace: kctl-inc-rel
spec:
  replicas: 2
  selector:
    matchLabels:
      app: api
  template:
    metadata:
      labels:
        app: api
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
EOF
cat > /root/kctl-release/api-hpa.yaml <<'EOF'
apiVersion: autoscaling/v2beta2
kind: HorizontalPodAutoscaler
metadata:
  name: api-hpa
  namespace: kctl-inc-rel
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: api
  minReplicas: 2
  maxReplicas: 4
  metrics:
  - type: Resource
    resource:
      name: cpu
      target:
        type: Utilization
        averageUtilization: 70
EOF
cat > /root/kctl-release/api-ing.yaml <<'EOF'
apiVersion: extensions/v1beta1
kind: Ingress
metadata:
  name: api-ing
  namespace: kctl-inc-rel
spec:
  rules:
  - host: api.example.test
    http:
      paths:
      - path: /v1
        backend:
          serviceName: api
          servicePort: 80
EOF
