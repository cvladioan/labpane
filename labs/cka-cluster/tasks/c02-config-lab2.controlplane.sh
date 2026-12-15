# items/c02-config.yaml lab2
fresh_ns cfg-vault
mkdir -p /opt/cfglab /opt/answers
rm -f /opt/answers/db-pass.txt
printf 'DB_USER=reporting\nDB_PASS=kestrel-92-lamp\n' > /opt/cfglab/db.env
