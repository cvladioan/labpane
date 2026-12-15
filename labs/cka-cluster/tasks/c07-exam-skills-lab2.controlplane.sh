# items/c07-exam-skills.yaml lab2
fresh_ns spd-ctx
rm -f /root/exam.conf /opt/answers/spd-ctx-pods.txt
k -n spd-ctx run spd-probe --image=busybox:1.37 -- sleep 3600
wait_pod spd-ctx spd-probe
