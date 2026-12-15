# items/c03-kubeadm.yaml lab14
fresh_ns c03-svc
k -n c03-svc run c03-client --image=busybox:1.37 --command -- sleep 3600
wait_pod c03-svc c03-client
