# items/c07-exam-skills.yaml lab9
rm -f /opt/answers/spd-viewer.yaml /opt/answers/spd-sa.txt
fresh_ns spd-sa
k -n spd-sa create serviceaccount deployer
