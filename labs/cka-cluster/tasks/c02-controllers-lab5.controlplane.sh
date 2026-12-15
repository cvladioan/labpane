# items/c02-controllers.yaml lab5
fresh_ns ctl-lab5
k -n ctl-lab5 create cronjob backup --image=busybox:1.37 --schedule='0 3 * * *' -- sh -c 'echo backing up'
k -n ctl-lab5 patch cronjob backup -p '{"spec":{"suspend":true}}'
