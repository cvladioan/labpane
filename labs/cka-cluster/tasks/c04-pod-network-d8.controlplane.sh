# items/c04-pod-network.yaml d8
mkdir -p /opt/answers /var/lib/labpane-c04
rm -f /opt/answers/c04-ncport.txt
fresh_ns net-ports
port=$((8081 + RANDOM % 3))
echo "$port" > /var/lib/labpane-c04/nc-port
k -n net-ports apply -f - <<EOF
apiVersion: v1
kind: Pod
metadata:
  name: listener
spec:
  nodeName: cka-control-plane
  tolerations:
  - operator: Exists
  containers:
  - name: c
    image: busybox:1.37
    command: ["sh", "-c", "while true; do printf 'HTTP/1.0 200 OK\n\nok\n' | nc -l -p $port; done"]
---
apiVersion: v1
kind: Pod
metadata:
  name: scanner
spec:
  nodeName: cka-worker
  containers:
  - name: c
    image: busybox:1.37
    command: ["sleep", "3600"]
EOF
k -n net-ports wait --for=condition=Ready pod/listener pod/scanner --timeout=90s
