# items/c03-extensions.yaml lab6
rm -f /opt/answers/lab6-priorities.txt
k delete crd tickets.lab6.c03.example.com --ignore-not-found
fresh_ns c03-lab6
k apply -f - <<'CRD'
apiVersion: apiextensions.k8s.io/v1
kind: CustomResourceDefinition
metadata:
  name: tickets.lab6.c03.example.com
spec:
  group: lab6.c03.example.com
  scope: Namespaced
  names: {plural: tickets, singular: ticket, kind: Ticket}
  versions:
  - name: v1
    served: true
    storage: true
    schema:
      openAPIV3Schema:
        type: object
        properties:
          spec:
            type: object
            required: [summary, priority]
            properties:
              summary: {type: string}
              priority:
                type: string
                enum: [low, normal, urgent]
CRD
k wait --for=condition=Established crd/tickets.lab6.c03.example.com --timeout=60s
wait_for 30 k -n c03-lab6 get tickets.lab6.c03.example.com
mkdir -p /root/lab6
cat > /root/lab6/scanner.yaml <<'EOF'
apiVersion: lab6.c03.example.com/v1
kind: Ticket
metadata:
  name: scanner-down
  namespace: c03-lab6
spec:
  summary: Scanner offline since Monday
  priority: critical
EOF
