# items/c02-config.yaml lab17
fresh_ns cfg-edge
mkdir -p /opt/cfglab
printf 'server {\n  listen 8080;\n  location / {\n    return 200 "edge-v1\\n";\n  }\n}\n' > /opt/cfglab/edge.conf
