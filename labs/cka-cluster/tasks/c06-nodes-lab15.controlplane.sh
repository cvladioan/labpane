# items/c06-nodes.yaml lab15
wait_for 90 sh -c "kubectl get node cka-worker -o jsonpath='{.status.conditions[?(@.type==\"MemoryPressure\")].status}' | grep -q True"
