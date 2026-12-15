# items/c01-pods.yaml lab4
fresh_ns pods-sel
mk() { k -n pods-sel run "$1" --image=busybox:1.37 --labels="env=$2,tier=$3" -- sleep 3600; }
mk shop-api prod app
mk shop-db prod db
mk shop-web prod web
mk qa-api qa app
mk qa-web qa web
mk dev-api dev app
