# items/c07-exam-skills.yaml lab5
rm -f /opt/answers/spd-api.txt
fresh_ns spd-api
k -n spd-api create serviceaccount watcher
