# items/c02-config.yaml lab14
fresh_ns cfg-dir
rm -rf /opt/cfglab/conf.d
mkdir -p /opt/cfglab/conf.d
printf 'workers=4\n' > /opt/cfglab/conf.d/a.conf
printf 'timeout=30\n' > /opt/cfglab/conf.d/b.conf
