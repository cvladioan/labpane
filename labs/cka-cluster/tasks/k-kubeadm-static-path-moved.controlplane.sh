# incidents/c03-kubeadm.yaml k-kubeadm-static-path-moved
wait_for 120 kubectl wait --for=condition=Ready node/cka-worker --timeout=10s
