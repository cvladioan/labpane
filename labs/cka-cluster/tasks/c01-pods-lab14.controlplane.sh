# items/c01-pods.yaml lab14
fresh_ns pods-probe
rm -f /opt/answers/pods-web.txt
k -n pods-probe run web --image=nginx:1.27-alpine --port=80 --labels=app=web
k -n pods-probe annotate pod web origin=setup
k -n pods-probe apply -f - <<'YAML'
apiVersion: v1
kind: Service
metadata:
  name: web
spec:
  selector:
    app: webs
  ports:
  - port: 80
    targetPort: 80
YAML
wait_pod pods-probe web
