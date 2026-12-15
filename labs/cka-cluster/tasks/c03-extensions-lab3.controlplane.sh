# items/c03-extensions.yaml lab3
k delete crd pipelines.lab3.c03.example.com --ignore-not-found
fresh_ns c03-lab3
k apply -f - <<'CRD'
apiVersion: apiextensions.k8s.io/v1
kind: CustomResourceDefinition
metadata:
  name: pipelines.lab3.c03.example.com
spec:
  group: lab3.c03.example.com
  scope: Namespaced
  names: {plural: pipelines, singular: pipeline, kind: Pipeline}
  versions:
  - name: v1
    served: true
    storage: true
    schema:
      openAPIV3Schema:
        type: object
        properties:
          spec:
            type: object
            required: [repo, stage]
            properties:
              repo: {type: string}
              stage:
                type: string
                description: Which step to run.
                enum: [build, test, release]
              retries: {type: integer, minimum: 0, maximum: 5}
CRD
k wait --for=condition=Established crd/pipelines.lab3.c03.example.com --timeout=60s
wait_for 30 k -n c03-lab3 get pipelines.lab3.c03.example.com
mkdir -p /root/lab3
cat > /root/lab3/pipeline.yaml <<'CR'
apiVersion: lab3.c03.example.com/v1
kind: Pipeline
metadata:
  name: deploy-main
  namespace: c03-lab3
spec:
  repo: git.example.com/shop
  stage: staging
  retries: "3"
CR
