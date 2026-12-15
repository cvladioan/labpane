# incidents/c04-ingress.yaml k-ing-tls-secret-elsewhere
fresh_ns ing-inc5 ing-inc5-certs
mkdir -p /opt/ingress-lab
cat > /opt/ingress-lab/tls.crt <<'PEM'
-----BEGIN CERTIFICATE-----
MIIBqDCCAU6gAwIBAgIUfMwKUwyZJTutBvzSwUNRi3BknDswCgYIKoZIzj0EAwIw
GzEZMBcGA1UEAwwQc2hvcC5leGFtcGxlLmNvbTAeFw0yNjEyMTUxMjIzMDFaFw0z
NjEyMTIxMjIzMDFaMBsxGTAXBgNVBAMMEHNob3AuZXhhbXBsZS5jb20wWTATBgcq
hkjOPQIBBggqhkjOPQMBBwNCAATxW63eRpMKMToY+DUW+4+38r379Wshr+Vuc78x
2npIugkRJ7mKpWGW9SkauQ0rXZfNPPNzuUrrCqLX2D7rylHQo3AwbjAdBgNVHQ4E
FgQUmk1seyU/kstFIBB1Vnp4zbGvLqQwHwYDVR0jBBgwFoAUmk1seyU/kstFIBB1
Vnp4zbGvLqQwDwYDVR0TAQH/BAUwAwEB/zAbBgNVHREEFDASghBzaG9wLmV4YW1w
bGUuY29tMAoGCCqGSM49BAMCA0gAMEUCICNF++p30I5IuCfBTZj6sVohkA5po9wp
efLZagAT1OVIAiEA+HfNJ/XbFNVEQiPp4WoWdcpMhpyZHkz5h0ADQbf86L8=
-----END CERTIFICATE-----
PEM
cat > /opt/ingress-lab/tls.key <<'PEM'
-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQg9OB4mJ5wWGnlum1/
t6QnPqKeYctBe98NyhmTYXSuaVOhRANCAATxW63eRpMKMToY+DUW+4+38r379Wsh
r+Vuc78x2npIugkRJ7mKpWGW9SkauQ0rXZfNPPNzuUrrCqLX2D7rylHQ
-----END PRIVATE KEY-----
PEM
app() {
  k -n "$1" apply -f - <<MANIFEST
apiVersion: v1
kind: ConfigMap
metadata:
  name: $2
data:
  default.conf: |
    server { listen 80; default_type text/plain; location / { return 200 "$2"; } }
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: $2
spec:
  replicas: 1
  selector:
    matchLabels: {app: $2}
  template:
    metadata:
      labels: {app: $2}
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
        volumeMounts: [{name: conf, mountPath: /etc/nginx/conf.d}]
      volumes: [{name: conf, configMap: {name: $2}}]
---
apiVersion: v1
kind: Service
metadata:
  name: $2
spec:
  selector: {app: $2}
  ports: [{port: ${3:-80}, targetPort: 80}]
MANIFEST
  wait_rollout "$1" deploy/"$2"
}
client() {
  k -n "$1" run client --image=busybox:1.37 --command -- sleep 7200
  wait_pod "$1" client
}
app ing-inc5 site
client ing-inc5
k -n ing-inc5-certs create secret tls site-tls --cert=/opt/ingress-lab/tls.crt --key=/opt/ingress-lab/tls.key
k -n ing-inc5 create ingress site --class=traefik --rule="site.example.com/*=site:8081,tls=site-tls"
k -n ing-inc5 annotate ingress site ticket=t-5150
