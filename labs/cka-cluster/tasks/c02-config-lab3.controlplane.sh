# items/c02-config.yaml lab3
fresh_ns cfg-env
k -n cfg-env create configmap hello-cfg --from-literal=text=salut --from-literal=other=unused
k -n cfg-env create secret generic hello-sec --from-literal=TOKEN=tok-7731 --from-literal=USER=agent
