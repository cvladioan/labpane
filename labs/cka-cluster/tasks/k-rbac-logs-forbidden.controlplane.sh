# incidents/c03-rbac.yaml k-rbac-logs-forbidden
fresh_ns rbac-i1
k -n rbac-i1 create serviceaccount ci-bot
k -n rbac-i1 create role ci-read --verb=get,list,watch --resource=pods
k -n rbac-i1 annotate role ci-read ticket=t-7001
k -n rbac-i1 create rolebinding ci-bot-read --role=ci-read --serviceaccount=rbac-i1:ci-bot
