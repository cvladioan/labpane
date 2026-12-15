# items/c07-mixed.yaml lab15
fresh_ns mx-ing
k -n mx-ing create deployment shop --image=nginx:1.27-alpine --port=80
k -n mx-ing expose deployment shop --port=80
k -n mx-ing create deployment shop-api --image=httpd:2.4-alpine --port=80
k -n mx-ing expose deployment shop-api --port=8080 --target-port=80
