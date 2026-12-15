# items/c03-rbac.yaml lab5
fresh_ns rbac-l5
k -n rbac-l5 create serviceaccount shipper
k -n rbac-l5 create role logs-reader --verb=get --resource=pods/log
k -n rbac-l5 annotate role logs-reader ticket=t-5530
k -n rbac-l5 create rolebinding shipper-logs --role=log-reader --serviceaccount=rbac-l5:shipper
