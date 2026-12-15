# items/c02-resources.yaml lab10
mkdir -p /opt/answers
rm -f /opt/answers/res-guaranteed.txt /opt/answers/res-besteffort.txt
fresh_ns resl10
k apply -f - <<'YAML'
apiVersion: v1
kind: Pod
metadata: {name: ledger, namespace: resl10}
spec:
  containers:
  - name: c
    image: busybox:1.37
    command: ["sleep", "3600"]
    resources:
      requests: {cpu: 50m, memory: 32Mi}
      limits: {cpu: 50m, memory: 32Mi}
---
apiVersion: v1
kind: Pod
metadata: {name: worker, namespace: resl10}
spec:
  containers:
  - name: c
    image: busybox:1.37
    command: ["sleep", "3600"]
    resources:
      requests: {cpu: 50m, memory: 32Mi}
---
apiVersion: v1
kind: Pod
metadata: {name: metrics, namespace: resl10}
spec:
  containers:
  - name: c
    image: busybox:1.37
    command: ["sleep", "3600"]
    resources:
      limits: {cpu: 100m}
---
apiVersion: v1
kind: Pod
metadata: {name: scratch, namespace: resl10}
spec:
  containers:
  - name: c
    image: busybox:1.37
    command: ["sleep", "3600"]
---
apiVersion: v1
kind: Pod
metadata: {name: tmp, namespace: resl10}
spec:
  containers:
  - name: c
    image: busybox:1.37
    command: ["sleep", "3600"]
YAML
wait_pod resl10 tmp
