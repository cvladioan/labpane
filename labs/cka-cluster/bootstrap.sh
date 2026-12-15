#!/bin/bash
# Turns a fresh kind cluster "cka" into the CKA lab: tools, add-ons, local charts, answer dirs and the heal snapshot.
# Run on the host as root by the lab helper right after `kind create cluster`. Needs the cache install.sh fills.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
CACHE=${LABPANE_CACHE:-/opt/labpane/cache}
KIND=${LABPANE_KIND_BIN:-kind}
CP=cka-control-plane
W=cka-worker
NODES="$CP $W"
say() { echo "== $*"; }
on() { local n=$1; shift; docker exec -i "$n" bash -c "$*"; }

say "Tools and shell setup on the nodes"
for n in $NODES; do
  docker exec "$n" mkdir -p /usr/local/lib/labpane /opt/answers /opt/backup /opt/upgrade
  docker cp "$HERE/lib.sh" "$n:/usr/local/lib/labpane/lib.sh"
  docker cp "$HERE/heal.sh" "$n:/usr/local/lib/labpane/heal.sh"
  on "$n" 'for c in k fresh_ns wait_rollout wait_pod wait_for; do
      printf "#!/bin/bash\nsource /usr/local/lib/labpane/lib.sh\n%s \"\$@\"\n" "$c" > /usr/local/bin/$c; chmod +x /usr/local/bin/$c; done
    cat > /etc/profile.d/labpane.sh <<"P"
[ -f /etc/kubernetes/admin.conf ] && export KUBECONFIG=/etc/kubernetes/admin.conf
alias k=kubectl
source <(kubectl completion bash 2>/dev/null) 2>/dev/null && complete -o default -F __start_kubectl k
export PS1="\u@$(cat /etc/labpane-node 2>/dev/null || hostname):\w# "
P
    grep -q profile.d/labpane.sh /root/.bashrc 2>/dev/null || echo "source /etc/profile.d/labpane.sh" >> /root/.bashrc'
  if [ -d "$CACHE/upgrade" ]; then docker cp "$CACHE/upgrade/." "$n:/opt/upgrade/"; fi
done
echo controlplane | docker exec -i $CP tee /etc/labpane-node >/dev/null
echo worker | docker exec -i $W tee /etc/labpane-node >/dev/null
on $CP 'mkdir -p /root/.kube && cp /etc/kubernetes/admin.conf /root/.kube/config'

say "etcdctl and etcdutl from the etcd image"
on $CP 'for i in $(seq 1 60); do p=$(pgrep -x etcd) && break; sleep 2; done
  for b in etcdctl etcdutl; do cp /proc/$p/root/usr/local/bin/$b /usr/local/bin/$b; done
  cat >> /etc/profile.d/labpane.sh <<"P"
export ETCDCTL_API=3
P'
[ -x "$CACHE/helm" ] && docker cp "$CACHE/helm" "$CP:/usr/local/bin/helm"

say "Preloading images"
imgs=$(cat "$HERE/images.txt" "$CACHE/addon-images.txt" 2>/dev/null | grep -v '^\s*#' | grep -v '^\s*$')
for i in $imgs; do docker image inspect "$i" >/dev/null 2>&1 || docker pull -q "$i" >/dev/null || echo "warning: could not pull $i"; done
# shellcheck disable=SC2086
"$KIND" load docker-image --name cka $imgs >/dev/null || echo "warning: kind load failed for some images"

say "Add-ons: metrics-server, Gateway API CRDs, Traefik"
docker cp "$CACHE/metrics-server.yaml" "$CP:/tmp/metrics-server.yaml"
docker cp "$CACHE/gateway-api.yaml" "$CP:/tmp/gateway-api.yaml"
docker cp "$(ls "$CACHE"/traefik-*.tgz | tail -1)" "$CP:/tmp/traefik.tgz"
on $CP 'export KUBECONFIG=/etc/kubernetes/admin.conf
  kubectl apply --server-side -f /tmp/gateway-api.yaml >/dev/null
  kubectl apply -f /tmp/metrics-server.yaml >/dev/null
  kubectl -n kube-system patch deploy metrics-server --type=json -p "[{\"op\":\"add\",\"path\":\"/spec/template/spec/containers/0/args/-\",\"value\":\"--kubelet-insecure-tls\"}]" >/dev/null
  helm upgrade --install traefik /tmp/traefik.tgz -n traefik --create-namespace \
    --set service.type=NodePort --set providers.kubernetesGateway.enabled=true \
    --set gateway.enabled=false --set gatewayClass.enabled=true --set gatewayClass.name=traefik \
    --set ingressClass.enabled=true --set ingressClass.isDefaultClass=false --set ingressClass.name=traefik \
    --set podDisruptionBudget.enabled=false --set image.pullPolicy=IfNotPresent >/dev/null
  kubectl -n kube-system rollout status deploy/metrics-server --timeout=240s >/dev/null || echo "warning: metrics-server not ready"
  kubectl -n traefik rollout status deploy/traefik --timeout=240s >/dev/null || echo "warning: traefik not ready"'

say "Local Helm charts in /opt/charts"
docker exec $CP mkdir -p /opt/charts
docker cp "$HERE/charts/webapp" "$CP:/opt/charts/webapp"
on $CP 'cd /opt/charts && helm package webapp --version 1.0.0 >/dev/null
  rm -rf /tmp/webapp11 && cp -r webapp /tmp/webapp11 && sed -i "s/tag: 1.27-alpine/tag: 1.28-alpine/" /tmp/webapp11/values.yaml
  sed -i "s/appVersion: .*/appVersion: \"1.28\"/" /tmp/webapp11/Chart.yaml && helm package /tmp/webapp11 --version 1.1.0 -d /opt/charts >/dev/null
  ls /opt/charts'

say "Known-good snapshot for the heal"
for n in $NODES; do on "$n" 'bash /usr/local/lib/labpane/heal.sh snapshot'; done
on $CP 'kubectl get nodes -o wide'
say "CKA cluster ready"
