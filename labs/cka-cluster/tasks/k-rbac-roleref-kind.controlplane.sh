# incidents/c03-rbac.yaml k-rbac-roleref-kind
fresh_ns rbac-i3
k -n rbac-i3 create rolebinding devs-view --role=view --group=rbac-i3-devs
k -n rbac-i3 annotate rolebinding devs-view ticket=t-7003
k -n rbac-i3 create secret generic db-pass --from-literal=pw=x
k -n rbac-i3 create deployment api --image=nginx:1.27-alpine
