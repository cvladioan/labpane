# items/c04-netpol.yaml lab11
fresh_ns np-tier
k -n np-tier run front --image=nginx:1.27-alpine --port=80 -l tier=front
k -n np-tier expose pod front --port=80
k -n np-tier run api --image=nginx:1.27-alpine --port=80 -l tier=api
k -n np-tier expose pod api --port=80
k -n np-tier run db --image=nginx:1.27-alpine --port=80 -l tier=db
k -n np-tier expose pod db --port=80
wait_pod np-tier front
wait_pod np-tier api
wait_pod np-tier db
