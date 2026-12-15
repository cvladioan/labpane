# items/c05-storageclass.yaml lab10
kubectl delete sc scl-bronze --ignore-not-found
mkdir -p /opt/scl
cat > /opt/scl/sc-bronze.yaml <<'EOF2'
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata:
  name: scl-bronze
provisioner: rancher.io/local-path
reclaimPolicy: Keep
volumeBindingMode: WaitForConsumer
allowVolumeExpansion: "yes"
EOF2
