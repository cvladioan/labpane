### Helm and Kustomize in one picture

Both tools solve the same problem: the same application must be deployed several times with small differences (a dev copy with one replica, a prod copy with five and another image tag). Copy-pasting YAML does not scale, so each tool keeps one source of truth and produces the variants.

**Helm** is a package manager. A *chart* is a folder of Go-templated manifests plus defaults; you feed it values and it renders manifests. Helm also remembers what it installed, so you can upgrade, inspect and roll back. **Kustomize** is template-free. You keep plain, valid YAML (a *base*) and describe changes on top of it (an *overlay*): add a prefix, change an image, patch a field. It is built into kubectl, with no extra binary.

On the exam both appear in the "cluster architecture" domain. The tasks are mechanical: install a chart with certain values, upgrade or roll back a release, build an overlay, apply it. Only the Helm documentation site and the Kubernetes docs are open to you, so know the commands well enough to type them without searching.

### Charts, releases and revisions

Three words carry most of the meaning:

- **Chart**: the package. A directory (or a `.tgz` made by `helm package`) holding `Chart.yaml` (name and version), `values.yaml` (defaults) and `templates/`.
- **Release**: one installation of a chart in a cluster, with a name you choose. The same chart can be installed many times under different release names. A release name is unique per namespace.
- **Revision**: every install, upgrade or rollback of a release adds a revision number, starting at 1.

Helm 3 has no server component. It stores each revision as a Secret of type `helm.sh/release.v1` in the release's namespace, named `sh.helm.release.v1.<release>.v<revision>`, labelled `owner=helm`, `name`, `status` and `version`. That is why `helm list` is namespaced: a release lives where its Secrets live. By default `helm upgrade` keeps the last 10 revisions.

A **repository** is an HTTP index of charts. `helm repo add NAME URL` registers one, `helm repo update` refreshes the local index and `helm search repo KEYWORD` (add `--versions` for all versions) searches it. Charts then have names like `bitnami/nginx`. In the labs there is no internet, so you install from a local directory or `.tgz` path instead: the commands are identical.

A typical exam task starts from a repository, so know this sequence:

```bash
helm repo add shop https://charts.example.com/stable
helm search repo shop/webapp --versions       # pick a CHART VERSION (not the APP VERSION)
helm show chart shop/webapp --version 1.1.0   # metadata, dependencies
helm install blog shop/webapp --version 1.1.0 -n web
helm pull shop/webapp --version 1.1.0 --untar # download and unpack to edit locally
```

Two columns in `helm search repo` are easy to mix up: `CHART VERSION` is the version of the package (what `--version` takes), `APP VERSION` is the version of the software inside. When you author a chart, `helm lint DIR` checks it for mistakes and `helm package DIR` produces the versioned `.tgz`.

### Install, upgrade and uninstall

```bash
helm install blog /opt/charts/webapp -n web --create-namespace
helm upgrade blog /opt/charts/webapp-1.1.0.tgz -n web
helm upgrade --install blog /opt/charts/webapp -n web      # install if missing, else upgrade
helm uninstall blog -n web
```

`--create-namespace` creates the namespace if it is missing (and `uninstall` leaves it behind). Without `--wait`, Helm reports success as soon as the API accepted the objects, even if the Pods never start. Add `--wait --timeout 90s` to block until the workload is ready; `--atomic` waits and automatically rolls back when the wait fails.

Uninstall deletes the release's objects and, by default, its history. `helm uninstall --keep-history` keeps the revision Secrets: the release then shows as `uninstalled` in `helm list --uninstalled` and could be rolled back.

Release statuses you will meet: `deployed`, `superseded` (an older revision), `failed`, `uninstalled`, `pending-install` and `pending-upgrade`. `helm list` hides everything except deployed and failed; `-a` shows all statuses and `-A` searches every namespace.

### Overriding values

The chart's `values.yaml` gives the defaults. Inspect them first with `helm show values CHART`; the keys you override must exist there. Precedence, lowest to highest: chart defaults, then each `-f file` (later files win), then `--set` (wins over everything).

```bash
helm install blog /opt/charts/webapp -n web --set replicaCount=3 --set image.tag=1.28-alpine
helm install blog /opt/charts/webapp -n web -f prod.yaml --set service.type=NodePort
```

```yaml
replicaCount: 3
image:
  tag: 1.28-alpine
service:
  type: NodePort
  port: 8080
```

`--set a.b=c` sets nested keys; `--set-string` forces a string (use it for values such as `true` or `12345` that must stay text). An upgrade does **not** remember earlier overrides: values you pass on `helm upgrade` replace the previous user values and everything else falls back to the chart's defaults. Repeat your `--set` flags, pass the same `-f` file, or add `--reuse-values` to carry over the overrides of the last revision. `--reset-values` is the explicit opposite.

`--reuse-values` has a catch when you upgrade to a **different chart version**: it reuses the whole set of values computed for the old revision, including the old chart's defaults. If the new chart changed a default (say `image.tag`), you keep the stale one. To get the new defaults and still keep your own overrides, use `--reset-then-reuse-values`, or simply pass `--set image.tag=...` again.

### Inspect, history and rollback

```bash
helm list -A                       # every release in every namespace
helm status blog -n web            # status, revision, notes
helm history blog -n web           # REVISION UPDATED STATUS CHART APP VERSION DESCRIPTION
helm get values blog -n web        # only what the user supplied (add --all for merged values)
helm get manifest blog -n web      # the YAML Helm applied
helm template blog /opt/charts/webapp --set replicaCount=2   # render locally, installs nothing
helm install blog /opt/charts/webapp --dry-run               # render and simulate an install
helm rollback blog 2 -n web        # go back to revision 2
```

To read an older revision, add `--revision N` to `helm get values` or `helm get manifest`. If an upgrade is killed halfway, the last revision stays in `pending-upgrade` and every later upgrade fails with "another operation is in progress": roll back to the last `deployed` revision to clear it.

A rollback does not rewind time: it creates a **new** revision that reuses the manifest and values of the old one. If you are at revision 4 and roll back to 2, history shows revision 5 with the description `Rollback to 2`. Without a revision number, `helm rollback` goes to the previous revision. `helm get values` answers "what did someone override?", `helm get manifest` answers "what is really deployed?", and `helm template` answers "what would this produce?" without touching the cluster.

### Kustomize bases, overlays and apply -k

A kustomization is a directory with a file named `kustomization.yaml` listing `resources`. A resource is a manifest file or another directory that has its own kustomization.

```bash
kubectl kustomize ./overlays/prod        # render to stdout, applies nothing
kubectl apply -k ./overlays/prod         # build and apply
kubectl delete -k ./overlays/prod        # build and delete the same objects
```

The standard layout is a **base** with the plain manifests and one **overlay** per environment that points at the base and adds changes:

```yaml
resources:
- ../../base
namespace: shop-prod
namePrefix: prod-
labels:
- pairs:
    env: prod
  includeSelectors: false
  includeTemplates: true
```

Paths are relative to the kustomization file. Individual files must live inside the kustomization directory; whole directories (bases) may be anywhere. The old `bases:` field is deprecated, so list bases under `resources`. `kubectl apply -f dir/` treats every file as a manifest and does not build anything: use `-k`.

### Transformers, patches and generators

Transformers are the top-level fields that rewrite every resource:

- `namespace` sets the namespace on namespaced objects. It does not create the Namespace object.
- `namePrefix` and `nameSuffix` rename every resource and rewrite the references between them, such as a Deployment's reference to a ConfigMap built in the same kustomization.
- `labels` adds labels; `includeSelectors: true` also writes them into selectors, `includeTemplates: true` writes them into Pod templates. The older `commonLabels` still works but is deprecated and always touches selectors.
- `images` changes images by name without editing the Deployment: `- name: nginx`, `newName`, `newTag`.
- `replicas` sets counts: `- name: web`, `count: 4`.

`patches` change specific fields, either from a file (`path:`) or inline (`patch: |-`), selected with a `target`:

```yaml
patches:
- target:
    kind: Deployment
    name: web
  patch: |-
    - op: replace
      path: /spec/replicas
      value: 3
```

That one is a JSON 6902 patch (a list of `op`/`path`/`value`). A strategic merge patch is a partial manifest that carries `apiVersion`, `kind` and `metadata.name`; lists such as `containers` and `env` merge by their `name` key instead of being replaced.

`configMapGenerator` (and `secretGenerator`) build objects from `literals`, `files` or `envs`. The generated name gets a content hash, like `settings-8gm2t5k9bf`. Kustomize rewrites every reference to the name in the same build, so a changed file produces a new name and the Pods roll. Set `options: {disableNameSuffixHash: true}` only when something outside the build needs a fixed name.

### Exam traps

- `helm list` without `-n` shows only the default namespace. Use `-A` when you do not know where a release lives.
- `helm upgrade` without your earlier `--set` flags silently resets those values.
- `helm rollback` increases the revision number; it never returns to the old number.
- `helm install` fails with "cannot re-use a name that is still in use" when the release exists in that namespace: use `upgrade --install`.
- `helm get values` shows only user-supplied values; add `--all` for defaults.
- Without `--wait` a Helm "success" proves nothing about the Pods.
- A `--set` key that does not exist in the chart is accepted silently and does nothing. Check `helm show values`.
- Older kustomizations use `commonLabels`, `patchesStrategicMerge` and `patchesJson6902`; they still build but are deprecated. Write `labels` and `patches` instead. `kubectl kustomize --enable-helm` renders a `helmCharts` entry, if a task needs it.
- Kustomize `namespace:` does not create the namespace, and `includeSelectors: true` changes a Deployment's immutable selector, so applying it over an existing Deployment fails.
- A kustomization that references a missing file fails at build time: run `kubectl kustomize` before `apply -k`.
- `kubectl apply -k` on a directory without a `kustomization.yaml` fails; `-f` on it applies raw files.

### Do it fast

```bash
helm list -A
helm show values /opt/charts/webapp
helm upgrade --install REL CHART -n NS --create-namespace --set k=v --wait
helm history REL -n NS && helm rollback REL N -n NS
helm get values REL -n NS ; helm get manifest REL -n NS
helm template REL CHART -f values.yaml > /opt/answers/out.yaml
kubectl kustomize DIR | less
kubectl apply -k DIR
```

Docs to search: "helm install", "helm upgrade", "helm rollback" on helm.sh/docs; "Declarative Management of Kubernetes Objects Using Kustomize" on kubernetes.io. In a hurry, write the overlay with a heredoc, run `kubectl kustomize` to check the output and only then `apply -k`.
