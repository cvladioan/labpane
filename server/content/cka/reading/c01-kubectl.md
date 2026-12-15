### Why kubectl speed is the exam

The exam is two hours of terminal work, and nearly every task is "make this object exist" or "find this value". Typing YAML by hand burns minutes you do not have. The habit to build is: let kubectl write the object for you, change only what is special, and let the API server's own documentation (`kubectl explain`) answer field questions without opening the browser.

Two facts about the environment shape everything. First, only the alias `k` and bash completion are set up, and every task may start a fresh SSH session, so aliases, variables and shell functions you define do not carry over. Learn the long forms of the flags you rely on. Second, each task names a **context** to use. Running the task in the wrong context or namespace is the most expensive mistake of all, because everything you do afterwards is correct and worth nothing.

### Imperative commands and generated YAML

Imperative commands build an object from flags. The creators you need most:

```bash
k run web --image=nginx:1.27-alpine --port=80 --labels=app=web,tier=front
k run lint --image=httpd:2.4-alpine --env=MODE=strict
k run tmp --image=busybox:1.37 --restart=Never -- sleep 3600
k create deployment api --image=httpd:2.4-alpine --replicas=3
k create job once --image=busybox:1.37 -- echo hello
k create cronjob nightly --image=busybox:1.37 --schedule="30 2 * * *" -- echo hello
k create namespace blue
k create configmap site --from-literal=mode=prod
```

`kubectl run` creates a bare **Pod** and nothing else. Everything after `--` is the container's arguments; add `--command` and it becomes the container's command instead. The container is named after the Pod, while `create deployment` names it after the image (`nginx` for `nginx:1.27-alpine`).

The exam trick is `--dry-run=client -o yaml`. It builds the object locally, prints it and sends nothing:

```bash
k run web --image=nginx:1.27-alpine --dry-run=client -o yaml > web.yaml
vim web.yaml          # add what the flags cannot express
k apply -f web.yaml
```

The output contains noise (`creationTimestamp: null`, `status: {}`, `resources: {}`); it is valid and can stay. `--dry-run=server` is different: the request goes through authentication, admission and validation, and only the write is skipped, so it catches errors that the client mode cannot. The flag needs a value; a bare `--dry-run` is not accepted.

When the flags of a command are fuzzy, `k create deployment -h` prints examples faster than any search.

```text
 flags --> k run/create --dry-run=client -o yaml --> file.yaml --> vim (add the extra field) --> k apply -f
                       (nothing is sent)                                                           |
                                                                       k get ... -o yaml / jsonpath: verify
```

Worked example. Task: in namespace `ops`, run Pod `quick` (image `busybox:1.37`, command `sleep 3600`) that terminates within 5 seconds when deleted. No flag sets the grace period, so generate and edit:

```bash
k config use-context kubernetes-admin@cka        # the context the task names
k create namespace ops
k -n ops run quick --image=busybox:1.37 --dry-run=client -o yaml --command -- sleep 3600 > quick.yaml
```

```yaml
spec:
  terminationGracePeriodSeconds: 5     # the line you add; leave the rest as generated
  containers:
  - command: ["sleep", "3600"]
    image: busybox:1.37
    name: quick
```

```bash
k apply -f quick.yaml
 # pod/quick created
k -n ops get pod quick -o jsonpath='{.spec.terminationGracePeriodSeconds}'
 # 5
```

Check the YAML went to the namespace you meant: the generated file has no `namespace:` line, so the `-n ops` on `apply` decides (add `-n ops` to it too), and a Pod in `default` would be a silent miss.

### Exposing, scaling and editing live objects

```bash
k expose deployment api --port=80 --target-port=8080 --name=api-svc --type=NodePort
k scale deployment api --replicas=5
k set image deployment/api httpd=httpd:2.4-alpine
k set env deployment/api MODE=blue
k set resources deployment/api --requests=cpu=50m --limits=memory=128Mi
k label pod web env=prod
k label pod web env=staging --overwrite
k label pod web env-
k annotate deployment api owner=ops
```

`expose` copies the **selector** of the object it exposes, so it needs no label knowledge from you; `create service` instead builds the selector `app=<name>`. `expose` has no flag to choose a nodePort, but `create service` has:

```bash
k create service clusterip pg --tcp=5432:5432
k create service nodeport web --tcp=80:8080 --node-port=30080
```

The `--tcp=PORT:TARGETPORT` pair sets the Service port and the container port. Add `--dry-run=client -o yaml` to print instead of create.

`label` and `annotate` refuse to change an existing key unless you add `--overwrite`, and a trailing dash removes a key.

`patch` changes one field without opening an editor:

```bash
k patch deployment api -p '{"spec":{"replicas":4}}'
k patch deployment api --type=json -p '[{"op":"replace","path":"/spec/replicas","value":4}]'
k patch pod stuck --type=merge -p '{"metadata":{"finalizers":null}}'
```

The default type is a strategic merge patch (lists such as `containers` merge by name). `--type=merge` replaces lists whole; `--type=json` applies explicit operations.

Most Pod fields cannot change after creation (image and activeDeadlineSeconds can, command and ports cannot). Then you recreate: `k replace --force -f pod.yaml` deletes the object and creates it from the file. `k delete pod x --force --grace-period=0` removes the API object immediately without waiting for the kubelet; use it only on stuck Pods, and know it does not defeat a finalizer.

`k create -f` fails with `AlreadyExists` when the object exists. `k apply -f` creates or updates, recording the file in the `kubectl.kubernetes.io/last-applied-configuration` annotation so later applies can work out what you removed. Changes made with imperative commands are not recorded there.

### Contexts, namespaces and the kubeconfig

A kubeconfig has three lists and a pointer. `clusters` hold an API server URL and its CA, `users` hold credentials, and a **context** is a named triple of cluster, user and an optional default namespace. `current-context` names the active one.

```yaml
apiVersion: v1
kind: Config
clusters:
- name: cka
  cluster: {server: "https://10.0.0.5:6443", certificate-authority-data: "..."}
users:
- name: kubernetes-admin
  user: {client-certificate-data: "...", client-key-data: "..."}
contexts:
- name: kubernetes-admin@cka
  context: {cluster: cka, user: kubernetes-admin, namespace: default}
current-context: kubernetes-admin@cka
```

```text
 current-context --> context "kubernetes-admin@cka" --+--> cluster: server URL + CA
                                                      +--> user: certificate or token
                                                      +--> namespace: default for -n
```

kubectl reads `--kubeconfig`, else the `KUBECONFIG` variable (a colon-separated list is merged), else `~/.kube/config`. When two files in the list define a cluster, user or context with the same name, the file listed first wins; later files only add names that are new. The commands:

```bash
k config get-contexts
k config current-context
k config use-context kubernetes-admin@cka
k config set-context --current --namespace=blue   # optional convenience
k config set-context ci --cluster=cka --user=kubernetes-admin --namespace=blue
k config view --minify
k --context other-ctx -n red get pods
```

`use-context` changes `current-context` in the file. The safest habit on the exam is to run the `use-context` command the task gives you and then put `-n <namespace>` on every command, so nothing depends on hidden state. `set-context --current --namespace=x` is an optional shortcut: it edits the active context, so every later command without `-n` lands in `x`; without `--current` it edits (or creates) the context you name. `config view --minify` shows only the active context, which is the quickest way to confirm where you are. `--context` and `-n` override for one command and change nothing. Secrets in the file are redacted unless you add `--raw`.

### Selecting: labels, fields and output formats

```bash
k get pods -A
k get pods -o wide --show-labels
k get pods -L app,tier
k get pods -l 'env in (prod,staging),tier!=db'
k get pods -l '!canary'
k get pods --field-selector=status.phase=Running,spec.nodeName=cka-worker
k get deploy -o name
k get pod web -o yaml
```

A label selector understands `=`, `==`, `!=`, `in`, `notin`, a bare key (exists) and `!key`; commas mean AND. A **field selector** filters on a few built-in fields only: for Pods they include `metadata.name`, `metadata.namespace`, `spec.nodeName`, `spec.restartPolicy`, `spec.schedulerName`, `spec.serviceAccountName`, `status.phase`, `status.podIP` and `status.nominatedNodeName`; only `=`, `==` and `!=` work, and an unsupported field gives an error. Selectors apply to `delete` too: `k delete pod -l app=old`.

Output formats: `wide`, `yaml`, `json`, `name`, `jsonpath`, `custom-columns` and `go-template`. `-o name` prints `kind/name` lines that you can feed into other commands.

### jsonpath, custom-columns and sort-by

Use jsonpath when the task says "write the value of ...". Wrap the template in single quotes so the shell leaves the braces alone.

```bash
k get pod web -o jsonpath='{.spec.nodeName}'
k get pods -o jsonpath='{.items[*].metadata.name}'
k get pods -o jsonpath='{range .items[*]}{.metadata.name}{"\t"}{.status.phase}{"\n"}{end}'
k get node -o jsonpath='{.items[*].status.addresses[?(@.type=="InternalIP")].address}'
k get pod web -o jsonpath='{.metadata.labels.kubernetes\.io/name}'
```

`[*]` joins all matches with spaces, `{range}...{end}` repeats the middle once per item (put `{"\n"}` inside for one line per item), `[?(@.field=="x")]` filters, and dots inside a key are escaped with a backslash. A single object has no `.items`; a list does.

`custom-columns` prints a table with headers you choose: `NAME:.metadata.name,NODE:.spec.nodeName`. No braces or `.items`; add `--no-headers` to drop the header row. `--sort-by` takes a jsonpath that points at the field to sort the listed objects on:

```bash
k get pods -o custom-columns=NAME:.metadata.name,NODE:.spec.nodeName,IMAGE:.spec.containers[*].image
k get pods --sort-by=.metadata.creationTimestamp
k get pods --sort-by='.status.containerStatuses[0].restartCount'
```

Redirect results with `> /opt/answers/file.txt` and read the file back before moving on.

Worked example. Task: "write the names of all Pods in `blue` that run on node `cka-worker`, oldest first, one per line, to `/opt/answers/blue-pods.txt`".

```bash
k -n blue get pods --field-selector=spec.nodeName=cka-worker --sort-by=.metadata.creationTimestamp \
  -o custom-columns=NAME:.metadata.name --no-headers > /opt/answers/blue-pods.txt
cat /opt/answers/blue-pods.txt
 # api-5d8c7f6b9-2jqkx
 # web
 # cache-7c4b8d5f6-hk9lw
```

The field selector filters on the server, `--sort-by` orders the list before printing, and `--no-headers` keeps the file clean. A jsonpath template with `{range .items[*]}{.metadata.name}{"\n"}{end}` gives the same lines. Verify with `cat` and `wc -l` against `k get pods -n blue -o wide`.

### Finding fields: explain and api-resources

`kubectl explain` documents the API served by your cluster, so it is always the right version:

```bash
k explain pod.spec.containers.livenessProbe
k explain deployment.spec.strategy --recursive
k explain cronjob --api-version=batch/v1
```

`--recursive` prints the whole field tree without descriptions, which is the quickest way to see spelling and nesting. `k api-resources` lists every resource type with `SHORTNAMES`, `APIVERSION`, `NAMESPACED` and `KIND`. Useful filters: `--namespaced=false`, `--api-group=apps`, `--verbs=list` and `-o name`. A resource's `APIVERSION` is what goes in the manifest's `apiVersion` field.

### Worked example: reading an apply error

The mechanism: `apply` sends the file to the API server, which decodes it strictly and checks the `apiVersion`/`kind` pair against the groups it serves. Both failures name what is wrong, so read the message before you open the file.

```bash
k apply -f cart.yaml
 # Error from server (BadRequest): error when creating "cart.yaml": Deployment in version "v1" cannot be handled as a Deployment: strict decoding error: unknown field "spec.replica"
```

The path `spec.replica` is misspelled. Find the correct name without leaving the terminal:

```bash
k explain deployment.spec | grep -i replica
 #   replicas	<integer>
sed -i 's/replica:/replicas:/' cart.yaml && k apply -f cart.yaml
 # deployment.apps/cart created
```

A different error: `no matches for kind "CronJob" in version "batch/v1beta1"` means the API version was removed. `k api-resources | grep -i cronjob` shows `batch/v1`; fix `apiVersion` and apply again. `the server doesn't have a resource type "deploymnt"` is a typo in a command, not a missing object: `k api-resources` lists the valid names. Verify the fix with `k get deploy cart` and `k rollout status deploy/cart`.

### Also on the exam: everyday commands

Several tasks are solved with one command that this lesson has not shown yet:

```bash
k create secret generic db --from-literal=user=app --from-literal=pass=s3cret
k create configmap site --from-file=index.html
k create serviceaccount builder
k set serviceaccount deployment/api builder
k set env deployment/api --from=configmap/site
k create role reader --verb=get,list --resource=pods
k create rolebinding reader-bind --role=reader --serviceaccount=blue:builder
k auth can-i list pods -n blue --as=system:serviceaccount:blue:builder
k rollout status deploy/api
k rollout undo deploy/api
k rollout restart deploy/api
k wait --for=condition=Available deploy/api --timeout=60s
k top pods -n blue --sort-by=memory
k exec web -n blue -- ls /usr/share/nginx/html
k diff -f web.yaml
k run tmp --rm -it --image=busybox:1.37 --restart=Never -n blue -- wget -qO- http://web
```

`--from-literal` and `--from-file` can repeat; `create secret generic` stores the values base64 encoded for you. `auth can-i` answers `yes` or `no` and `--as` tests another identity without switching users. `set env --from` imports every key of a ConfigMap or Secret as environment variables, and `set serviceaccount` changes the identity of a workload. `rollout undo` returns to the previous revision. The last line is the throwaway client Pod: `--rm` deletes it after the command ends, `-it` attaches your terminal and `--restart=Never` makes it a Pod instead of a Deployment. It is how you test a Service from inside the cluster. Everything after `--` runs in the container, not in your shell. The vim settings that make YAML editing painless (`set expandtab tabstop=2 shiftwidth=2`) belong in your first minute of every exam; c07-exam-skills covers them.

### Exam traps

- Skipping the `k config use-context` command the task gives you, or leaving out `-n <namespace>` and landing in `default`.
- Using `set-context --current --namespace` and forgetting it: the next task may start in that namespace. Putting `-n` on every command avoids the trap.
- After `ssh node`, kubectl does not work there; `exit` back first.
- Using `kubectl run` and expecting a Deployment, or `create deployment` and looking for a container named after the Deployment.
- Forgetting `--overwrite` when relabelling, or typing `-p` JSON with single quotes inside single quotes.
- Putting jsonpath in double quotes so the shell eats `$` or backslashes, or using `.items` on a single object.
- `-A` with `-n`: a name needs a namespace. `k delete all --all` does not delete ConfigMaps, Secrets or PVCs.
- `--field-selector` on a field that is not supported, instead of a label selector or jsonpath.
- Forgetting that `apply` over an object built imperatively works but warns about the missing last-applied annotation.
- Not reading the answer file back after redirecting output into it.

### Do it fast

```bash
k config use-context CTX
k -n NS get pods                          # -n on every command
k run NAME --image=IMG --dry-run=client -o yaml > p.yaml
k create deploy NAME --image=IMG --replicas=N --dry-run=client -o yaml > d.yaml
k expose deploy NAME --port=P --target-port=T --type=ClusterIP
k set image deploy/NAME C=IMG
k label|annotate TYPE NAME key=value --overwrite
k get TYPE -l key=value -o jsonpath='{.items[*].metadata.name}'
k get TYPE --sort-by=.metadata.creationTimestamp
k explain TYPE.spec.FIELD --recursive
k api-resources --namespaced=false -o name
```

The doc pages to search are "kubectl Quick Reference" (jsonpath and sort examples), "JSONPath Support" and "Organizing Cluster Access Using kubeconfig Files".
