#!/bin/bash
# Bring a CKA lab node back to its known-good state before the next task (run inside the node as root).
#   heal.sh snapshot   take the known-good copy (once, after bootstrap)
#   heal.sh node       restore node files and services (both nodes)
#   heal.sh cluster    restore cluster objects (control plane only, after both nodes are healed)
set -uo pipefail
B=/root/.lp-heal
FILES="/var/lib/kubelet/config.yaml /var/lib/kubelet/kubeadm-flags.env /etc/containerd/config.toml /etc/crictl.yaml"
DIRS="/etc/kubernetes/manifests /etc/systemd/system/kubelet.service.d"
export KUBECONFIG=/etc/kubernetes/admin.conf
label_keys() { kubectl get "$1" -o jsonpath='{.metadata.labels}' | grep -oE '"[^"]+":"' | sed -E 's/^"//; s/":"$//' | sort; }
norm() { sed -E 's/v1\.37\.[0-9]+/v1.37.X/g' "$@"; }
only_versions() {
  local d=$1 m
  diff -q <(ls "$B/dirs$d") <(ls "$d") >/dev/null || return 1
  for m in "$d"/*; do diff -q <(norm "$m") <(norm "$B/dirs$m") >/dev/null || return 1; done
}

snapshot() {
  rm -rf "$B" && mkdir -p "$B/files" "$B/dirs" "$B/conf"
  for f in $FILES; do [ -f "$f" ] && install -D -m 644 "$f" "$B/files$f"; done
  for d in $DIRS; do [ -d "$d" ] && mkdir -p "$B/dirs$d" && cp -a "$d/." "$B/dirs$d/"; done
  for f in /etc/kubernetes/*.conf; do [ -f "$f" ] && cp -a "$f" "$B/conf/"; done
  if [ -f /etc/kubernetes/admin.conf ]; then
    strip() { sed -E '/^\s*(resourceVersion|uid|creationTimestamp|generation):/d; /^status:/,$d'; }
    for o in configmap/coredns deployment/coredns configmap/kube-proxy daemonset/kube-proxy; do
      kubectl -n kube-system get "$o" -o yaml | strip > "$B/${o/\//-}.yaml"
    done
    # Node label keys at bootstrap: heal removes any label a task added later.
    for n in $(kubectl get nodes -o name); do label_keys "$n" > "$B/labels-${n#node/}.txt"; done
  fi
  echo snapshot taken
}

node() {
  local kubelet=0 containerd=0 f d
  for f in $FILES; do
    [ -f "$B/files$f" ] || continue
    if ! cmp -s "$B/files$f" "$f"; then
      install -D -m 644 "$B/files$f" "$f"
      case "$f" in *crictl*) ;; *containerd*) containerd=1 ;; *) kubelet=1 ;; esac
    fi
  done
  for d in $DIRS; do
    [ -d "$B/dirs$d" ] || continue
    if ! diff -rq "$B/dirs$d" "$d" >/dev/null 2>&1; then
      # A kubeadm upgrade changes only versions in the manifests: keep it and make it the new known-good.
      if [ "$d" = /etc/kubernetes/manifests ] && only_versions "$d"; then
        cp -a "$d/." "$B/dirs$d/"
        continue
      fi
      rm -rf "$d" && mkdir -p "$d" && cp -a "$B/dirs$d/." "$d/"
      [ "$d" = /etc/systemd/system/kubelet.service.d ] && kubelet=1
    fi
  done
  for f in "$B"/conf/*.conf; do
    [ -f "$f" ] || continue
    t=/etc/kubernetes/$(basename "$f")
    cmp -s "$f" "$t" || { cp -a "$f" "$t"; kubelet=1; }
  done
  systemctl daemon-reload
  if [ $containerd = 1 ] || ! systemctl is-active -q containerd; then systemctl enable -q containerd; systemctl restart containerd; kubelet=1; fi
  if [ $kubelet = 1 ] || ! systemctl is-active -q kubelet; then systemctl enable -q kubelet; systemctl restart kubelet; fi
  echo node healed
}

cluster() {
  local end=$(( $(date +%s) + 240 ))
  until kubectl get --raw=/readyz >/dev/null 2>&1; do
    [ "$(date +%s)" -ge "$end" ] && { echo "API server did not come back" >&2; exit 1; }
    sleep 3
  done
  for n in $(kubectl get nodes -o name); do
    kubectl uncordon "${n#node/}" >/dev/null 2>&1
    # Taints other than the control plane's own come from tasks.
    for t in $(kubectl get "$n" -o jsonpath='{range .spec.taints[*]}{.key}:{.effect}{"\n"}{end}'); do
      case "$t" in node-role.kubernetes.io/control-plane:NoSchedule|node.kubernetes.io/*) ;; *) kubectl taint node "${n#node/}" "$t-" >/dev/null 2>&1 ;; esac
    done
    if [ -f "$B/labels-${n#node/}.txt" ]; then
      for l in $(label_keys "$n" | comm -23 - "$B/labels-${n#node/}.txt"); do kubectl label "$n" "$l-" >/dev/null 2>&1; done
    else
      for l in $(kubectl get "$n" -o jsonpath='{.metadata.labels}' | grep -o '"labpane/[^"]*"' | tr -d '"'); do kubectl label "$n" "$l-" >/dev/null 2>&1; done
    fi
    # A task may have removed the control plane's own taint; put it back.
    if kubectl get "$n" -o jsonpath='{.metadata.labels}' | grep -q '"node-role.kubernetes.io/control-plane"'; then
      kubectl taint node "${n#node/}" node-role.kubernetes.io/control-plane:NoSchedule --overwrite >/dev/null 2>&1
    fi
    for a in $(kubectl get "$n" -o jsonpath='{.metadata.annotations}' | grep -o '"labpane/[^"]*"' | tr -d '"'); do kubectl annotate "$n" "$a-" >/dev/null 2>&1; done
  done
  kubectl delete namespace -l labpane/task=1 --wait=false >/dev/null 2>&1
  local proxy_before proxy_after
  proxy_before=$(kubectl -n kube-system get cm kube-proxy -o jsonpath='{.data}' 2>/dev/null | md5sum)
  for o in configmap-coredns deployment-coredns configmap-kube-proxy daemonset-kube-proxy; do
    [ -f "$B/$o.yaml" ] && kubectl replace -f "$B/$o.yaml" >/dev/null 2>&1 || kubectl apply -f "$B/$o.yaml" >/dev/null 2>&1
  done
  proxy_after=$(kubectl -n kube-system get cm kube-proxy -o jsonpath='{.data}' 2>/dev/null | md5sum)
  [ "$proxy_before" != "$proxy_after" ] && kubectl -n kube-system rollout restart ds kube-proxy >/dev/null
  # Exactly one default StorageClass: standard.
  for sc in $(kubectl get sc -o name); do
    [ "$sc" = storageclass.storage.k8s.io/standard ] && continue
    kubectl annotate "$sc" storageclass.kubernetes.io/is-default-class- >/dev/null 2>&1
  done
  kubectl annotate sc standard storageclass.kubernetes.io/is-default-class=true --overwrite >/dev/null 2>&1
  mkdir -p /opt/answers /opt/backup
  kubectl wait --for=condition=Ready node --all --timeout=180s >/dev/null 2>&1 || echo "warning: a node is not Ready yet" >&2
  echo cluster healed
}

case "${1:-}" in
  snapshot) snapshot ;;
  node) node ;;
  cluster) cluster ;;
  *) echo "usage: heal.sh snapshot|node|cluster" >&2; exit 2 ;;
esac
