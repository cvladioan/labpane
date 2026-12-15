# items/c04-pod-network.yaml d2
mkdir -p /opt/answers /var/lib/labpane-c04
rm -f /opt/answers/c04-podips.txt
fresh_ns net-ips
k -n net-ips apply -f - <<EOF
apiVersion: v1
kind: Pod
metadata:
  name: ips-w
spec:
  nodeName: cka-worker
  containers:
  - name: c
    image: busybox:1.37
    command: ["sleep", "3600"]
---
apiVersion: v1
kind: Pod
metadata:
  name: ips-cp
spec:
  nodeName: cka-control-plane
  tolerations:
  - operator: Exists
  containers:
  - name: c
    image: busybox:1.37
    command: ["sleep", "3600"]
EOF
k -n net-ips wait --for=condition=Ready pod/ips-w pod/ips-cp --timeout=90s
k -n net-ips get pod ips-w -o jsonpath='{.status.podIP}' > /var/lib/labpane-c04/ips-w
echo >> /var/lib/labpane-c04/ips-w
k -n net-ips get pod ips-cp -o jsonpath='{.status.podIP}' > /var/lib/labpane-c04/ips-cp
echo >> /var/lib/labpane-c04/ips-cp
