# items/c04-netpol.yaml lab17
rm -f /opt/answers/np-n17-db.txt
fresh_ns np-n17-batch np-n17-data
for n in db cache; do
  k -n np-n17-data run $n --image=registry.k8s.io/e2e-test-images/agnhost:2.53 -l app=$n --port=8080 -- netexec --http-port=8080
  k -n np-n17-data create service clusterip $n --tcp=80:8080
done
k -n np-n17-batch run batch --image=busybox:1.37 -l role=batch -- sleep 3600
wait_pod np-n17-data db
wait_pod np-n17-data cache
wait_pod np-n17-batch batch
k apply -f - <<'EOF2'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: lock-out
  namespace: np-n17-batch
spec:
  podSelector: {}
  policyTypes: [Egress]
EOF2
