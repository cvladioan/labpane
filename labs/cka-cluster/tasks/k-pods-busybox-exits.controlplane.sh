# incidents/c01-pods.yaml k-pods-busybox-exits
fresh_ns pods-ledger
k -n pods-ledger run ledger --image=busybox:1.37
for i in $(seq 40); do
  n=$(kubectl -n pods-ledger get pod ledger -o jsonpath='{.status.containerStatuses[0].restartCount}' 2>/dev/null || true)
  [ "${n:-0}" -ge 1 ] && break
  sleep 2
done
