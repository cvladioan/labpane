# items/c04-coredns.yaml lab7
fresh_ns dns-stub
IMG=$(k -n kube-system get deploy coredns -o jsonpath='{.spec.template.spec.containers[0].image}')
k apply -f - <<EOF
apiVersion: v1
kind: ConfigMap
metadata:
  name: corp-dns-conf
  namespace: dns-stub
data:
  Corefile: |
    corp.example:1053 {
        errors
        hosts {
            10.20.30.40 db.corp.example
            fallthrough
        }
    }
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: corp-dns
  namespace: dns-stub
spec:
  replicas: 1
  selector:
    matchLabels:
      app: corp-dns
  template:
    metadata:
      labels:
        app: corp-dns
    spec:
      containers:
      - name: dns
        image: $IMG
        imagePullPolicy: IfNotPresent
        args: ["-conf", "/etc/coredns/Corefile"]
        volumeMounts:
        - name: conf
          mountPath: /etc/coredns
      volumes:
      - name: conf
        configMap:
          name: corp-dns-conf
---
apiVersion: v1
kind: Service
metadata:
  name: corp-dns
  namespace: dns-stub
spec:
  selector:
    app: corp-dns
  ports:
  - name: dns-udp
    port: 53
    protocol: UDP
    targetPort: 1053
  - name: dns-tcp
    port: 53
    protocol: TCP
    targetPort: 1053
EOF
k -n dns-stub run probe --image=busybox:1.37 -- sleep 3600
wait_rollout dns-stub deploy/corp-dns
wait_pod dns-stub probe
