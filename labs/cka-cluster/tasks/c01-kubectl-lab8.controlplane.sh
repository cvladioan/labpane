# items/c01-kubectl.yaml lab8
fresh_ns kctl-fs
k -n kctl-fs run fs-ok-1 --image=nginx:1.27-alpine
k -n kctl-fs run fs-ok-2 --image=nginx:1.27-alpine
k -n kctl-fs create deployment ingest --image=nginx:1.27-alpine-slim --replicas=2
wait_pod kctl-fs fs-ok-1
wait_pod kctl-fs fs-ok-2
wait_for 60 k -n kctl-fs get pods -l app=ingest -o jsonpath='{.items[1].metadata.name}'
sleep 5
rm -f /opt/answers/kctl-notrunning.txt
