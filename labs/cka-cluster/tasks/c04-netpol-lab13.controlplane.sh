# items/c04-netpol.yaml lab13
fresh_ns np-duplex
for n in app db other; do
  k -n np-duplex run $n --image=nginx:1.27-alpine --port=80 -l app=$n
  k -n np-duplex expose pod $n --port=80
done
k -n np-duplex run client --image=busybox:1.37 -l role=client -- sleep 3600
k -n np-duplex run stranger --image=busybox:1.37 -l role=stranger -- sleep 3600
for n in app db other client stranger; do wait_pod np-duplex $n; done
