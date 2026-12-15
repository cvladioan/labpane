# items/c07-mixed.yaml lab4
fresh_ns mx-logs
rm -f /opt/answers/mx-fatal.txt
for p in a b c; do
  msg="INFO started"
  if [ "$p" = b ]; then msg="FATAL disk full"; fi
  k apply -f - <<EOF2
apiVersion: v1
kind: Pod
metadata:
  name: fleet-$p
  namespace: mx-logs
  labels:
    app: fleet
spec:
  terminationGracePeriodSeconds: 1
  containers:
  - name: main
    image: busybox:1.37
    command: ["sh", "-c", "echo '$msg'; sleep 3600"]
EOF2
done
wait_pod mx-logs fleet-a
wait_pod mx-logs fleet-b
wait_pod mx-logs fleet-c
