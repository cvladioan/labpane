# items/c03-rbac.yaml lab7
fresh_ns rbac-l7
rm -rf /opt/answers/rbac-l7
k delete csr rbac-l7-sana --ignore-not-found
k -n rbac-l7 run probe --image=busybox:1.37 --command -- sleep 3600
