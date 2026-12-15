# incidents/c01-pods.yaml k-pods-etl-two-faults
fresh_ns pods-etl
k apply -f - <<'EOF'
apiVersion: v1
kind: Pod
metadata:
  name: etl
  namespace: pods-etl
spec:
  volumes:
  - name: work
    emptyDir: {}
  initContainers:
  - name: extract
    image: busybox:1.37
    command: ["sh", "-c", "printf 'a\\nb\\nc\\n' > /data/out.csv"]
    volumeMounts:
    - name: work
      mountPath: /data
      readOnly: true
  containers:
  - name: load
    image: busybox:1.37
    env:
    - name: DATADIR
      value: /data
    command: ["sh", "-c", "test -s \"$DATA_DIR/out.csv\" && echo loaded-$(grep -c . \"$DATA_DIR/out.csv\") && sleep 3600"]
    volumeMounts:
    - name: work
      mountPath: /data
EOF
sleep 12
