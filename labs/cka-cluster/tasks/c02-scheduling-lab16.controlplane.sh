# items/c02-scheduling.yaml lab16
fresh_ns sched-two
k get clusterrolebinding -o custom-columns=NAME:.metadata.name,SA:.subjects[*].name --no-headers | awk '$2 ~ /lab-sched/ {print $1}' | xargs -r kubectl delete clusterrolebinding
IMG=$(k -n kube-system get pod -l component=kube-scheduler -o jsonpath='{.items[0].spec.containers[0].image}')
k -n sched-two create serviceaccount lab-sched
k -n sched-two apply -f - <<YAML
apiVersion: v1
kind: ConfigMap
metadata:
  name: lab-sched-config
data:
  config.yaml: |
    apiVersion: kubescheduler.config.k8s.io/v1
    kind: KubeSchedulerConfiguration
    leaderElection:
      leaderElect: false
    profiles:
    - schedulerName: lab-sched
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: lab-sched
spec:
  replicas: 1
  selector:
    matchLabels:
      app: lab-sched
  template:
    metadata:
      labels:
        app: lab-sched
    spec:
      serviceAccountName: lab-sched
      nodeSelector:
        node-role.kubernetes.io/control-plane: ""
      tolerations:
      - key: node-role.kubernetes.io/control-plane
        operator: Exists
        effect: NoSchedule
      containers:
      - name: scheduler
        image: ${IMG}
        imagePullPolicy: IfNotPresent
        command: ["kube-scheduler", "--config=/etc/sched/config.yaml"]
        volumeMounts:
        - name: cfg
          mountPath: /etc/sched
      volumes:
      - name: cfg
        configMap:
          name: lab-sched-config
---
apiVersion: v1
kind: Pod
metadata:
  name: pinned
spec:
  schedulerName: lab-sched
  containers:
  - name: web
    image: nginx:1.27-alpine
YAML
wait_for 90 bash -c '[ "$(kubectl -n sched-two get deploy lab-sched -o jsonpath={.status.readyReplicas})" = 1 ]'
