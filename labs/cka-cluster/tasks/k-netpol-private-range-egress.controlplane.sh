# incidents/c04-netpol.yaml k-netpol-private-range-egress
fresh_ns np-fence
k -n np-fence run inventory --image=nginx:1.27-alpine --port=80 -l app=inventory
k -n np-fence expose pod inventory --port=80
k -n np-fence run vault --image=nginx:1.27-alpine --port=80 -l app=vault
k -n np-fence expose pod vault --port=80
k -n np-fence run scraper --image=busybox:1.37 -l role=scraper -- sleep 3600
wait_pod np-fence inventory
wait_pod np-fence vault
wait_pod np-fence scraper
k apply -f - <<'EOF'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: scraper-out
  namespace: np-fence
spec:
  podSelector:
    matchLabels:
      role: scraper
  policyTypes: [Egress]
  egress:
  - to:
    - namespaceSelector:
        matchLabels:
          kubernetes.io/metadata.name: kube-system
      podSelector:
        matchLabels:
          k8s-app: kube-dns
    ports:
    - protocol: UDP
      port: 53
    - protocol: TCP
      port: 53
  - to:
    - ipBlock:
        cidr: 0.0.0.0/0
        except:
        - 10.0.0.0/8
        - 172.16.0.0/12
        - 192.168.0.0/16
EOF
