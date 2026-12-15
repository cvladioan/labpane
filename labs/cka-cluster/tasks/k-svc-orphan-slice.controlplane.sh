# incidents/c04-services.yaml k-svc-orphan-slice
fresh_ns svcinc-billing
k -n svcinc-billing run ledger-pg --image=nginx:1.27-alpine
k -n svcinc-billing run client --image=busybox:1.37 --command -- sleep 3600
wait_pod svcinc-billing ledger-pg
wait_pod svcinc-billing client
IP=$(k -n svcinc-billing get pod ledger-pg -o jsonpath={.status.podIP})
k apply -f - <<YAML
apiVersion: v1
kind: Service
metadata:
  name: ledger-db
  namespace: svcinc-billing
spec:
  ports:
  - port: 5432
    protocol: TCP
---
apiVersion: discovery.k8s.io/v1
kind: EndpointSlice
metadata:
  name: ledger-db-1
  namespace: svcinc-billing
  labels:
    kubernetes.io/service-name: ledgerdb
addressType: IPv4
ports:
- protocol: TCP
  port: 8080
endpoints:
- addresses:
  - $IP
YAML
