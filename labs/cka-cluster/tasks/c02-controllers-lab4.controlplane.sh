# items/c02-controllers.yaml lab4
fresh_ns ctl-lab4
k -n ctl-lab4 create cronjob sweeper --image=busybox:1.37 --schedule='0 * * * *' -- date
k -n ctl-lab4 annotate cronjob sweeper labpane/keep=original
