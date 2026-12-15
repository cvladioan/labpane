# items/c02-controllers.yaml lab16
fresh_ns ctl-lab16
k -n ctl-lab16 create cronjob janitor --image=busybox:1.37 --schedule='*/30 * * * *' -- sh -c 'echo sweeping'
