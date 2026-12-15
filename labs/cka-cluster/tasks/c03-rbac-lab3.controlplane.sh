# items/c03-rbac.yaml lab3
fresh_ns rbac-l3 rbac-l3-b
k -n rbac-l3 create deployment inventory --image=nginx:1.27-alpine
k -n rbac-l3 create secret generic db-pass --from-literal=password=s3cret
