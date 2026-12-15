# items/c01-kubectl.yaml lab7
fresh_ns kctl-sel
k -n kctl-sel run a-web-prod --image=nginx:1.27-alpine --labels=tier=web,env=prod
k -n kctl-sel run b-web-dev --image=nginx:1.27-alpine --labels=tier=web,env=dev
k -n kctl-sel run c-db-prod --image=nginx:1.27-alpine --labels=tier=db,env=prod
k -n kctl-sel run d-web-prod --image=nginx:1.27-alpine --labels=tier=web,env=prod
k -n kctl-sel run e-web-noenv --image=nginx:1.27-alpine --labels=tier=web
rm -f /opt/answers/kctl-web-live.txt
