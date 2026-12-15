# incidents/c02-controllers.yaml k-ctl-cron-suspended
fresh_ns ctl-mail
k -n ctl-mail create cronjob digest --image=busybox:1.37 --schedule='* * * * *' -- sh -c 'echo digest sent'
k -n ctl-mail annotate cronjob digest ticket=t-1207
k -n ctl-mail patch cronjob digest -p '{"spec":{"suspend":true}}'
