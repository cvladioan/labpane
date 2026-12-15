# incidents/c02-deployments.yaml k-deploy-pending-nodeselector
fresh_ns post
k -n post create deployment mailer --image=nginx:1.27-alpine --replicas=3
wait_rollout post deploy/mailer
k -n post annotate deploy/mailer labpane/original=yes
k -n post patch deploy mailer -p '{"spec":{"template":{"spec":{"nodeSelector":{"disktype":"ssd"}}}}}'
wait_for 40 k -n post get rs -o name
