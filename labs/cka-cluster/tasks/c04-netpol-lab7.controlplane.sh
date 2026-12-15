# items/c04-netpol.yaml lab7
fresh_ns np-vault
k -n np-vault run vault --image=nginx:1.27-alpine --port=80 -l app=vault
k -n np-vault expose pod vault --port=80
k -n np-vault run ci --image=busybox:1.37 -l role=ci -- sleep 3600
k -n np-vault run intruder --image=busybox:1.37 -l role=intruder -- sleep 3600
wait_pod np-vault vault
wait_pod np-vault ci
wait_pod np-vault intruder
