# incidents/c01-kubectl.yaml k-kctl-report-empty-counts
fresh_ns kctl-inc-rep
k -n kctl-inc-rep run steady --image=nginx:1.27-alpine
k -n kctl-inc-rep run flaky --image=busybox:1.37 -- sh -c 'sleep 3; exit 1'
wait_pod kctl-inc-rep steady
cat > /root/kctl-restarts.sh <<'EOF'
#!/bin/bash
# nightly report: Pod name and restart count of the first container
kubectl --kubeconfig /etc/kubernetes/admin.conf -n kctl-inc-rep get pods -o jsonpath='{range .items[*]}{.metadata.name} {.status.containerStatus[0].restartCount}{"\n"}{end}' > /opt/answers/kctl-restarts.txt
EOF
chmod +x /root/kctl-restarts.sh
wait_for 50 bash -c '[ "$(kubectl --kubeconfig /etc/kubernetes/admin.conf -n kctl-inc-rep get pod flaky -o jsonpath={.status.containerStatuses[0].restartCount})" -ge 1 ]'
/root/kctl-restarts.sh
