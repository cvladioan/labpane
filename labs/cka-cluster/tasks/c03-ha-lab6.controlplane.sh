# items/c03-ha.yaml lab6
mkdir -p /opt/answers
H=$(printf 'a%.0s' $(seq 1 64))
printf '#!/bin/bash\nkubeadm join k8s-api.example.internal:6444 --token abcdef.0123456789abcdef --discovery-token-ca-cert-hash sha256:%s --certificate-key 0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c4b5a69788796a5b4c3d2e1f0\n' "$H" > /opt/answers/join-cp.sh
