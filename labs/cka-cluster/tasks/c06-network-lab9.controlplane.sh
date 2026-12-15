# items/c06-network.yaml lab9
fresh_ns nw-name-a nw-name-b
k -n nw-name-b create deployment data --image=nginx:1.27-alpine
k -n nw-name-b expose deployment data --port=80
wait_rollout nw-name-b deploy/data
k -n nw-name-a create configmap client-cfg --from-literal=BACKEND=http://data
k -n nw-name-a apply -f - <<'EOF2'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: client
spec:
  replicas: 1
  selector:
    matchLabels: {app: client}
  template:
    metadata:
      labels: {app: client}
    spec:
      containers:
      - name: caller
        image: busybox:1.37
        env:
        - name: BACKEND
          valueFrom:
            configMapKeyRef:
              name: client-cfg
              key: BACKEND
        command: ["sh", "-c"]
        args:
        - |
          while true; do
            if wget -q -T 2 -O /dev/null "$BACKEND"; then echo "backend ok"; else echo "backend failed"; fi
            sleep 3
          done
EOF2
wait_rollout nw-name-a deploy/client
wait_for 40 sh -c "k -n nw-name-a logs deploy/client --tail=1 | grep -q failed"
