# items/c02-config.yaml lab5
fresh_ns cfg-tls
mkdir -p /opt/cfglab/tls
openssl req -x509 -newkey rsa:2048 -nodes -keyout /opt/cfglab/tls/tls.key -out /opt/cfglab/tls/tls.crt -subj /CN=shop.cfg.test -days 30 2>/dev/null
