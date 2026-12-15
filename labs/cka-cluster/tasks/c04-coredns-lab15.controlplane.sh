# items/c04-coredns.yaml lab15
fresh_ns dns-helm
rm -f /opt/answers/dns-helm-port.txt
k -n dns-helm run probe --image=busybox:1.37 -- sleep 3600
wait_pod dns-helm probe
