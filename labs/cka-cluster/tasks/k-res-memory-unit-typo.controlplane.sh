# incidents/c02-resources.yaml k-res-memory-unit-typo
fresh_ns res-inc-unit
k -n res-inc-unit create deployment invoices --image=nginx:1.27-alpine --replicas=2
k -n res-inc-unit set resources deploy/invoices --requests=cpu=50m,memory=400Gi --limits=memory=500Gi
k -n res-inc-unit annotate deploy/invoices ticket=t-3302
wait_for 30 k -n res-inc-unit get pods -o name
