# incidents/c07-exam-skills.yaml k-exam-wrong-namespace-deploy
fresh_ns exam-prod exam-staging
k -n exam-staging create deployment ledger --image=httpd:2.4-alpine --replicas=2
k -n exam-staging create configmap ledger-cfg --from-literal=region=eu
k -n exam-staging create deployment staging-keep --image=httpd:2.4-alpine
k -n exam-prod create deployment prod-keep --image=httpd:2.4-alpine
k -n exam-staging rollout status deploy/ledger --timeout=90s
