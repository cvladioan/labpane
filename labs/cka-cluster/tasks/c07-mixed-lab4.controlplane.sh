# items/c07-mixed.yaml lab4
fresh_ns mx-logs
rm -f /opt/answers/mx-fatal.txt /opt/answers/mx-info.txt
for p in a b c; do
  extra=""
  if [ "$p" = b ]; then extra="echo 'FATAL disk full';"; fi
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
    command: ["sh", "-c", "for i in \$(seq 15); do echo 'INFO tick'; done; $extra sleep 3600"]
EOF2
done
wait_pod mx-logs fleet-a
wait_pod mx-logs fleet-b
wait_pod mx-logs fleet-c
