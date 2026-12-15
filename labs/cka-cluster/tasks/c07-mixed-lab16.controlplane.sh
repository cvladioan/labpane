# items/c07-mixed.yaml lab16
fresh_ns mx-dns
rm -f /opt/answers/mx-dns-ip.txt /opt/answers/mx-dns-name.txt
k -n mx-dns create deployment catalog --image=nginx:1.27-alpine --port=80
k -n mx-dns expose deployment catalog --port=80
