# Helpers for CKA lab setup and solution scripts (installed on every node as /usr/local/bin commands too).
export KUBECONFIG=${KUBECONFIG:-/etc/kubernetes/admin.conf}
k() { kubectl "$@"; }
fresh_ns() {
  local ns
  for ns in "$@"; do
    kubectl delete namespace "$ns" --ignore-not-found --wait=true --timeout=120s >/dev/null
    kubectl create namespace "$ns" >/dev/null
    kubectl label namespace "$ns" labpane/task=1 --overwrite >/dev/null
  done
}
wait_rollout() { kubectl -n "$1" rollout status "$2" --timeout=180s >/dev/null; }
wait_pod() { kubectl -n "$1" wait --for=condition=Ready "pod/$2" --timeout=180s >/dev/null; }
wait_for() {
  local secs=$1; shift
  local end=$(( $(date +%s) + secs ))
  until "$@" >/dev/null 2>&1; do
    if [ "$(date +%s)" -ge "$end" ]; then echo "wait_for: timed out after ${secs}s: $*" >&2; return 1; fi
    sleep 2
  done
}
export -f k fresh_ns wait_rollout wait_pod wait_for 2>/dev/null || true
