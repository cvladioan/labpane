### Why configuration lives outside the image

An image should be the same in dev, staging and production. What changes between them (a database host, a log level, a feature flag, a password) belongs in the cluster, not in the image. Kubernetes gives you two objects for that:

- a **ConfigMap** holds non-confidential settings: short values, or whole files such as an nginx config;
- a **Secret** holds sensitive values: passwords, tokens, TLS keys, registry credentials.

Both are namespaced, both are plain key/value maps, and both are limited to about 1 MiB. A Pod can only reference ConfigMaps and Secrets **in its own namespace**. Secrets and ConfigMaps are consumed in the same two ways: as **environment variables** or as **files in a volume**. Nearly every exam task is one of those two, plus a creation command.

### Creating ConfigMaps

Three sources, and you can mix them in one command:

```bash
k create configmap app-cfg --from-literal=LOG_LEVEL=info --from-literal=REGION=eu-west
k create configmap site --from-file=nginx.conf               # key = file name
k create configmap site --from-file=main.conf=nginx.conf     # key = main.conf
k create configmap site --from-file=conf.d/                  # one key per file in the directory
k create configmap envs --from-env-file=app.env              # each KEY=VALUE line becomes a key
```

`--from-file` stores the file content under a key named after the file unless you write `key=path`. `--from-env-file` is different: the file is parsed line by line, so its lines become separate keys, and its own name is not used. Add `--dry-run=client -o yaml` to any of these to print the manifest instead of creating it. `k get cm` shows `NAME`, `DATA` (the number of keys) and `AGE`; `k describe cm` prints the values.

A manifest uses `data:` for text and `binaryData:` for base64-encoded bytes:

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: app-cfg
  namespace: shop
data:
  LOG_LEVEL: info
  app.properties: |
    mode=fast
    retries=3
```

### Creating Secrets

A Secret has a `type` that tells Kubernetes (and tools) what keys to expect. Three creation commands cover the exam:

```bash
k create secret generic db --from-literal=username=app --from-literal=password='S3cret!'
k create secret generic keys --from-file=ssh=./id_rsa
k create secret tls web-tls --cert=tls.crt --key=tls.key
k create secret docker-registry regcred --docker-server=registry.example.com \
  --docker-username=ci --docker-password=pw --docker-email=ci@example.com
```

`generic` makes type `Opaque`. `tls` makes `kubernetes.io/tls` with exactly the keys `tls.crt` and `tls.key`. `docker-registry` makes `kubernetes.io/dockerconfigjson` with one key, `.dockerconfigjson`, which a Pod uses through `imagePullSecrets`. To avoid repeating that in every Pod, list the Secret once on the ServiceAccount (`k patch sa builder -p '{"imagePullSecrets":[{"name":"regcred"}]}'`): every new Pod that uses the account inherits it. `--from-file=PATH` on a Secret keeps the file name as the key (`id_rsa`), just as for ConfigMaps. In `k get secret -A` you will also meet types you did not create, such as `bootstrap.kubernetes.io/token` and `kubernetes.io/service-account-token`: the cluster uses them itself. The **type of an existing Secret cannot be changed**: delete it and create it again.

### Secrets are encoded, not encrypted

In the API, Secret values live under `data:` and are **base64-encoded**. Base64 is a transport encoding anyone can reverse; it is not encryption. Anyone who can `get` the Secret can read it, and by default it is stored unencrypted in etcd. Real protection comes from RBAC (limit who can read Secrets) and from **encryption at rest**, which the API server enables with an `EncryptionConfiguration` file passed through `--encryption-provider-config`. A mounted Secret volume is backed by memory (tmpfs) on the node, never written to its disk.

```bash
k get secret db -o jsonpath='{.data.password}' | base64 -d
echo -n 'S3cret!' | base64        # -n matters: without it the newline is encoded too
```

When you write a manifest you can skip the encoding with `stringData:`. It accepts plain text, is write-only (you never see it again in `get -o yaml`), and is merged into `data` when the object is saved. If a key appears in both, `stringData` wins.

```yaml
apiVersion: v1
kind: Secret
metadata:
  name: db
type: Opaque
stringData:
  password: S3cret!
```

### Using them as environment variables

Pick one key, or import them all:

```yaml
containers:
- name: app
  image: busybox:1.37
  command: ["sh", "-c", "echo $GREETING $DB_PASS; sleep 3600"]
  env:
  - name: GREETING            # one key, renamed
    valueFrom:
      configMapKeyRef:
        name: app-cfg
        key: LOG_LEVEL
  - name: DB_PASS
    valueFrom:
      secretKeyRef:
        name: db
        key: password
  envFrom:                    # every key becomes a variable
  - configMapRef:
      name: app-cfg
    prefix: CFG_              # optional: CFG_LOG_LEVEL, CFG_REGION
  - secretRef:
      name: db
```

The quickest way to wire a whole ConfigMap or Secret into an existing Deployment is `k set env deploy/api --from=configmap/app-cfg --prefix=APP_` (use `--from=secret/NAME` for a Secret); it adds an `envFrom` entry and rolls the Pods. Keys are case-sensitive, so `log_level` and `LOG_LEVEL` are different variables.

If a name is defined twice, `env` beats `envFrom`, and a later `envFrom` entry beats an earlier one. In `command` and `args`, Kubernetes itself expands `$(NAME)` for variables defined in `env`; inside `sh -c` the shell expands `$NAME`.

### Using them as files

```yaml
spec:
  containers:
  - name: web
    image: nginx:1.27-alpine
    volumeMounts:
    - name: conf
      mountPath: /etc/nginx/conf.d
    - name: creds
      mountPath: /etc/creds
      readOnly: true
  volumes:
  - name: conf
    configMap:
      name: site
  - name: creds
    secret:
      secretName: db          # note: secretName, not name
      defaultMode: 0400
      items:
      - key: password
        path: db/pass.txt     # file /etc/creds/db/pass.txt, other keys not mounted
```

Each key becomes a file named after the key (or the `path` from `items`). Mounting a volume on a directory **hides everything that was in that directory in the image**; mounting on `/etc/nginx` would remove `nginx.conf`. To place a single file without hiding its neighbours, mount with `subPath: filename` and a `mountPath` that ends in the file name. `defaultMode` sets file permissions (default 0644) and a per-item `mode` overrides it; write it in octal in YAML.

### When the source changes

| How it is consumed | Does a running Pod see an edit? |
|---|---|
| env var (`valueFrom`, `envFrom`) | No. Values are read when the container starts. Restart the Pods: `k rollout restart deploy/NAME`. |
| volume mount | Yes, eventually. The kubelet refreshes the files after a delay (a minute or so, not instantly), and the application must re-read them. |
| volume mount with `subPath` | Never. The file stays as it was until the Pod is recreated. |

Editing a ConfigMap does not roll a Deployment, because the Pod template did not change. Setting `immutable: true` on a ConfigMap or Secret locks its data: edits are refused, the flag cannot be turned off, and the only way to change values is to delete the object and create it again (or, better, create `app-cfg-v2` and point the Deployment at it, which also triggers a clean rollout). Immutable objects also spare the API server from watching them.

### Missing references

A reference to a ConfigMap or Secret that does not exist, or to a key that is not in it, is an error unless the reference says `optional: true`.

- Env var references: the container is never created. `k get pods` shows **`CreateContainerConfigError`**, and `k describe pod` shows an event such as `configmap "app-cfg" not found` or `couldn't find key LOG_LEVEL in ConfigMap shop/app-cfg`.
- Volumes: the Pod stays in `ContainerCreating` with a `FailedMount` event.
- With `optional: true` the Pod starts anyway: the variable is simply absent, or the volume is empty.

Once you create the missing object or key, the kubelet retries by itself; you do not have to delete the Pod, though the next retry can take a short while.

### Exam traps

- `--from-file` keeps the file name as the key; `--from-env-file` splits the file into keys. They are not interchangeable.
- `echo 'x' | base64` encodes a trailing newline. Use `echo -n` or `printf`, or use `stringData`.
- Putting plain text under `data:` fails with an invalid base64 error.
- Changing a ConfigMap does not restart anything. Env vars stay old until the Pods are replaced; `subPath` mounts stay old forever.
- `secretName` for a Secret volume, `name` for a ConfigMap volume.
- A Secret's `type` cannot be edited, and an `immutable` object cannot be edited at all.
- Mounting a whole volume over a directory hides the directory's original files.
- A Secret in another namespace is invisible to the Pod.
- `k describe secret` shows byte counts, never values; do not conclude the Secret is empty.

### Do it fast

```bash
k create cm NAME --from-literal=K=V --from-file=PATH --from-env-file=PATH
k create secret generic NAME --from-literal=K=V
k create secret tls NAME --cert=C --key=K
k create secret docker-registry NAME --docker-server=S --docker-username=U --docker-password=P
k get secret NAME -o jsonpath='{.data.KEY}' | base64 -d
k run p --image=busybox:1.37 --dry-run=client -o yaml -- sleep 3600 > p.yaml   # then add env or volumes
k set env deploy/NAME --from=configmap/CM [--prefix=P_]
k rollout restart deploy/NAME
k describe pod POD | tail -20            # events show the missing key
```

For manifests, search kubernetes.io/docs for "ConfigMaps", "Secrets" and "Configure a Pod to Use a ConfigMap"; the examples there contain `envFrom`, `configMapKeyRef` and volume `items` ready to copy.
