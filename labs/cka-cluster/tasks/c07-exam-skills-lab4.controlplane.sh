# items/c07-exam-skills.yaml lab4
fresh_ns spd-force
k -n spd-force run spd-job --image=busybox:1.37 --labels=team=ops -- sleep 3600
wait_pod spd-force spd-job
