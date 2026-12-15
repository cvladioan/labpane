# incidents/c06-control-plane.yaml k-cp-apiserver-audit-flags
mkdir -p /etc/kubernetes/audit
printf 'apiVersion: audit.k8s.io/v1\nkind: Policy\nrules:\n- level: Metadata\n' > /etc/kubernetes/audit/policy.yaml
sed -i 's#^\( *\)- --secure-port=6443$#&\n\1- --audit-policy-file=/etc/kubernetes/audit/policy.yaml\n\1- --audit-log-path=/var/log/kubernetes/audit/audit.log#' /etc/kubernetes/manifests/kube-apiserver.yaml
