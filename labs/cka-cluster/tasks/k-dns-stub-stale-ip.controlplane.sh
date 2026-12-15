# incidents/c04-coredns.yaml k-dns-stub-stale-ip
fresh_ns dns-inc-stub
IMG=$(k -n kube-system get deploy coredns -o jsonpath='{.spec.template.spec.containers[0].image}')
k apply -f - <<EOF
apiVersion: v1
kind: ConfigMap
metadata:
  name: corp-dns-conf
  namespace: dns-inc-stub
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
  namespace: dns-inc-stub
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
  namespace: dns-inc-stub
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
k -n dns-inc-stub run probe --image=busybox:1.37 -- sleep 3600
wait_rollout dns-inc-stub deploy/corp-dns
wait_pod dns-inc-stub probe
kubectl apply -f - <<'EOF'
apiVersion: v1
kind: ConfigMap
metadata:
  name: coredns
  namespace: kube-system
data:
  Corefile: |
    .:53 {
        errors
        health {
           lameduck 5s
        }
        ready
        kubernetes cluster.local in-addr.arpa ip6.arpa {
           pods insecure
           fallthrough in-addr.arpa ip6.arpa
           ttl 30
        }
        prometheus :9153
        forward . /etc/resolv.conf {
           max_concurrent 1000
        }
        cache 30
        loop
        reload
        loadbalance
    }
    corp.example:53 {
        errors
        cache 30
        forward . 10.96.99.99
    }
EOF
kubectl -n kube-system rollout restart deploy coredns
kubectl -n kube-system rollout status deploy coredns --timeout=120s
