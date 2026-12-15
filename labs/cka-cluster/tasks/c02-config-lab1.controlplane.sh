# items/c02-config.yaml lab1
fresh_ns cfg-site
mkdir -p /opt/cfglab
printf 'server {\n  listen 8080;\n}\n' > /opt/cfglab/site.conf
