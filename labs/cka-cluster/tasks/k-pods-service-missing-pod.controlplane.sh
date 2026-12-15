# incidents/c01-pods.yaml k-pods-service-missing-pod
fresh_ns pods-catalog
for n in a b c; do
  k -n pods-catalog run catalog-$n --image=nginx:1.27-alpine --labels=app=catalog
  k -n pods-catalog annotate pod catalog-$n ticket=t-8842-$n
done
k -n pods-catalog expose pod catalog-a --port=80 --name=catalog --selector=app=catalog
for n in a b c; do wait_pod pods-catalog catalog-$n; done
k -n pods-catalog label pod catalog-c app-
k -n pods-catalog label pod catalog-c aap=catalog
