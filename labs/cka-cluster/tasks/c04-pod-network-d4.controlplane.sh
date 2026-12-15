# items/c04-pod-network.yaml d4
mkdir -p /opt/answers
rm -f /opt/answers/c04-hostnet.txt
fresh_ns net-hostid
k -n net-hostid apply -f - <<EOF
apiVersion: v1
kind: Pod
metadata:
  name: meter-a
spec:
  nodeName: cka-worker
  containers:
  - {name: c, image: "busybox:1.37", command: ["sleep", "3600"]}
---
apiVersion: v1
kind: Pod
metadata:
  name: meter-b
spec:
  nodeName: cka-worker
  hostNetwork: true
  containers:
  - {name: c, image: "busybox:1.37", command: ["sleep", "3600"]}
---
apiVersion: v1
kind: Pod
metadata:
  name: meter-c
spec:
  nodeName: cka-worker
  containers:
  - {name: c, image: "busybox:1.37", command: ["sleep", "3600"]}
---
apiVersion: v1
kind: Pod
metadata:
  name: meter-d
spec:
  nodeName: cka-worker
  hostNetwork: true
  containers:
  - {name: c, image: "busybox:1.37", command: ["sleep", "3600"]}
EOF
k -n net-hostid wait --for=condition=Ready pod --all --timeout=90s
