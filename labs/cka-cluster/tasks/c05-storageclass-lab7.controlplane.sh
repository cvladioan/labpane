# items/c05-storageclass.yaml lab7
mkdir -p /opt/answers
rm -f /opt/answers/scl-immediate.txt
kubectl delete sc scl-fa scl-fb scl-fc --ignore-not-found
kubectl apply -f - <<'EOF2'
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata:
  name: scl-fa
  labels:
    scl-set: a
provisioner: rancher.io/local-path
volumeBindingMode: WaitForFirstConsumer
---
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata:
  name: scl-fb
  labels:
    scl-set: a
provisioner: rancher.io/local-path
volumeBindingMode: Immediate
---
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata:
  name: scl-fc
  labels:
    scl-set: a
provisioner: rancher.io/local-path
volumeBindingMode: WaitForFirstConsumer
EOF2
