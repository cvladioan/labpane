# incidents/c03-security.yaml k-sec-psa-label-typo
fresh_ns sec-i5
k -n sec-i5 apply -f - <<'YAML'
apiVersion: v1
kind: Pod
metadata:
  name: legacy
spec:
  hostNetwork: true
  containers:
  - name: legacy
    image: busybox:1.37
    command: ["sleep", "3600"]
YAML
wait_pod sec-i5 legacy
k label ns sec-i5 pod-security.kubernetes.io/enfroce=restricted pod-security.kubernetes.io/warn=restricted --overwrite
