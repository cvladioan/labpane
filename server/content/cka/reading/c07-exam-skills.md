### How the exam terminal works

The exam is two hours of real work in a remote desktop (PSI). You get a terminal, one browser tab limited to kubernetes.io/docs, kubernetes.io/blog, helm.sh/docs and github.com/kubernetes, and 15 to 20 tasks. You need 66%. People pass by losing fewer minutes to friction.

The environment is the same shape every time:

- Several clusters exist. Every task starts with a line like `kubectl config use-context <name>`, and many then say which node to work on.
- For node work you `ssh <node>` and then `sudo -i` to become root. When you are done you leave both: `exit` (root), `exit` (ssh). Forgetting the second `exit` is how people run `kubectl` on a node that has no kubeconfig and waste a minute wondering why it fails.
- Each task is a fresh session. `k` (alias for `kubectl`) and bash completion are already set up. Anything else you define, such as `export do="--dry-run=client -o yaml"`, lives only in the shell you typed it in. It takes five seconds to retype, so do not build a toolbox you cannot rebuild.
- Inside the terminal, copy and paste are `Ctrl+Shift+C` and `Ctrl+Shift+V`. A plain `Ctrl+C` is an interrupt. Practise this before the exam, because pasting a long command wrongly is a classic time sink.
- The task text is your specification. Names, namespaces, images and file paths are given; copy them from the task rather than retyping.

### Context and namespace on every task

A kubeconfig **context** bundles a cluster, a user and a default namespace. The exam gives you one context per task and expects you to select it before anything else. Working in the wrong cluster is the most expensive mistake you can make, because the work looks perfect and scores zero.

```bash
k config use-context kubernetes-admin@cka     # the line the task gives you
k config current-context                      # confirm
k config set-context --current --namespace=blue   # optional, never required
k config view --minify                        # shows cluster, user and namespace in use
```

The safe habit is `-n blue` on every command whenever the task names a namespace. Setting a default with `set-context --current --namespace=blue` is an optional shortcut that persists in the kubeconfig, so if you use it, confirm with `config view --minify` and undo it when the task ends. When the task names no namespace, remember that you are in `default`.

When a manifest file carries `metadata.namespace`, `kubectl apply -f` honours it. If you pass `-n other` and the file says `blue`, kubectl refuses with an error saying the namespace of the object does not match the one on the command line. If the file has no namespace, the object goes to whatever namespace your context or `-n` selects.

You can also work in a copy of the kubeconfig without risking the original: `cp /etc/kubernetes/admin.conf /root/work.conf`, then `k --kubeconfig /root/work.conf config set-context ...`. The `KUBECONFIG` environment variable does the same for a whole shell.

### Generate YAML, then edit it

Typing a manifest from memory is slow and typo-prone. Generate it, then change only what the task needs.

```bash
k create deployment api --image=httpd:2.4-alpine --replicas=2 --dry-run=client -o yaml > /opt/answers/api.yaml
k run probe --image=busybox:1.37 --dry-run=client -o yaml -- sleep 3600 > /root/probe.yaml
k expose deployment api --port=80 --dry-run=client -o yaml
k apply -f /opt/answers/api.yaml
```

`--dry-run=client -o yaml` builds the object locally and prints it; nothing is sent. Redirect it to the exact path the task names. `--dry-run=server` sends the request through validation and admission but does not store it, which catches problems the client cannot see.

Some fields cannot be edited on a live object. Most of a Pod spec (command, args, env, ports, volumes) is immutable once the Pod exists; only things like the image can change, and `k edit` will refuse the save and leave your edited copy in a file under `/tmp`. The fast way out is to replace the object from a corrected manifest:

```bash
k replace --force -f /tmp/kubectl-edit-1234.yaml
```

`replace --force` **deletes the object and creates it again**. The name is the same but the UID is new, Pods are restarted, and any Pods managed by it go away briefly. Use it when the task allows the object to be recreated, never on something that must stay up, and never when the task says "without recreating".

Other generators save typing as well: `k create role`, `k create rolebinding`, `k create configmap` and `k create secret generic` build the object in one command, and `k run NAME --image=IMG --command -- sleep 3600` puts the words after `--` into `command` instead of `args`. To fill an answer file, pick the field with `-o jsonpath='{.items[*].metadata.name}'`, `-o custom-columns=NAME:.metadata.name` or `--sort-by=.metadata.creationTimestamp` and redirect it to the path the task names. To remove a Pod without waiting, `k delete pod NAME --now` skips the grace period.

`apply` is declarative and merges; `create` fails with `AlreadyExists` if the object is there; `replace` overwrites the whole object. Running `apply` on something first made imperatively prints a harmless warning about a missing `last-applied-configuration` annotation.

**Worked example.** Task: "Context `kubernetes-admin@cka`. In namespace `blue`, create Deployment `api` (`httpd:2.4-alpine`, 2 replicas) with env `MODE=prod`, and save the manifest to `/opt/answers/api.yaml`." Four moves:

```bash
k config use-context kubernetes-admin@cka
k -n blue create deployment api --image=httpd:2.4-alpine --replicas=2 --dry-run=client -o yaml > /opt/answers/api.yaml
sed -i '/image: httpd/a\        env:\n        - {name: MODE, value: prod}' /opt/answers/api.yaml
k -n blue apply -f /opt/answers/api.yaml && k -n blue rollout status deploy/api
```

You could also create the Deployment and run `k -n blue set env deploy/api MODE=prod`, but then the file would not exist. The deliverables decide the route.

### Editing YAML fast in vim

You do not need to be a vim expert. You need about ten moves and the habit of fixing the editor before you paste anything.

Type this first when you open a file:

```
:set expandtab tabstop=2 shiftwidth=2
```

YAML forbids tab characters for indentation, and this setting makes the Tab key and `>>` produce two spaces.

| Keys | Effect |
| --- | --- |
| `i`, `Esc` | insert mode, back to normal mode |
| `dd`, `3dd` | delete (cut) one line, three lines |
| `yy`, `p` | copy a line, paste below |
| `>>`, `<<` | indent, un-indent a line by one shiftwidth |
| `V` then `j` and `>` | select lines, then indent them all |
| `u`, `Ctrl+r` | undo, redo |
| `/word`, `n` | search, next match |
| `:set paste` | stop auto-indent from staircasing pasted text |
| `:%s/old/new/g` | replace in the whole file |
| `:wq`, `:q!` | save and quit, quit without saving |

Paste is the trap. If you paste a block into insert mode and the lines drift further right on each row, run `:set paste` before pasting, then `:set nopaste` afterwards.

For a one-line change, skip the editor. `sed -i 's/replicas: 2/replicas: 3/' file.yaml` is quicker than opening vim and cannot mangle the indentation.

### Finding the field: explain and the docs

You are allowed the docs, so the skill is finding the right page in under a minute. Try the cluster first, because it knows exactly what v1.37 accepts.

```bash
k explain pod.spec.terminationGracePeriodSeconds
k explain deployment.spec.strategy --recursive
k api-resources | grep -i network
k api-resources --namespaced=false
```

`explain` takes a dotted path and prints the type, description and children. `--recursive` prints the whole tree of names without descriptions: ideal for locating where a field lives. `api-resources` shows short names, API groups and whether a kind is namespaced.

For concepts and complete examples, search the docs with the object's own name, which usually lands on the page with a YAML you can copy:

- RBAC tasks: "role binding" or "using RBAC authorization".
- Storage: "persistent volumes", "storage classes", "configure a pod to use a persistent volume".
- Networking: "network policies", "ingress", "gateway api httproute".
- Cluster work: "upgrading kubeadm clusters", "operating etcd clusters", "kubeadm certs".
- Scheduling: "taints and tolerations", "assign pods to nodes".
- Packaging: "kustomize", and the Helm docs for `helm upgrade` and `helm rollback`.
- Any command syntax: "kubectl cheat sheet" or "kubectl quick reference".

Copy a YAML from a docs page, then change only names, labels and the fields the task mentions. Search results for older blog posts may show retired APIs; prefer the docs pages.

### Verify before you move on

A task is done when you have seen the end state, not when the command returned. Spend ten to twenty seconds on a check:

```bash
k -n blue get deploy,pod,svc -o wide
k -n blue rollout status deploy/api --timeout=60s
k -n blue get endpointslices -l kubernetes.io/service-name=api
k -n blue describe pod <name> | tail -20
k -n blue get events --sort-by=.lastTimestamp | tail
```

Read the status, not just the existence. `Pending`, `ImagePullBackOff` and `CrashLoopBackOff` mean the object exists and is still wrong. A Service with no endpoints means a selector or Pod problem. `k get ep` still works, but the Endpoints API is deprecated and prints a warning, so prefer EndpointSlices or the `Endpoints:` line of `describe svc`. If the task asked for a file at `/opt/answers/x.txt`, `cat` it. And re-read the task one last time against what you produced: the namespace, the exact name, the image tag, the port.

### Budgeting two hours

Two hours over 15 to 20 tasks is about six to seven minutes each, but the tasks are unequal. Each shows its weight, and a long troubleshooting task may be worth more than a quick RBAC one. Work in two passes.

1. **First pass.** Read the whole task, including the last line. Do the tasks you can finish confidently. If you are stuck at about the planned time, **flag** the task in the exam interface and move on. Take the quick wins first.
2. **Second pass.** Go back to flagged tasks, biggest weight first. Leave the last ten minutes for a sweep of verifications.

A time plan that works for 17 tasks in 120 minutes:

```text
 0-80 min   pass 1: 17 tasks, about 4-5 min each, flag anything that stalls at 8 min
80-110 min  pass 2: flagged tasks, highest weight first
110-120 min sweep: re-run the checks of the earlier tasks, cat the answer files
```

Many tasks are scored on several end-state checks, so partial credit is real: a Deployment with the right image but wrong replica count may still earn something. Do the checkable parts first, finish the rest if time allows, and never abandon a task with nothing saved. Do not delete work in a panic; a half-correct state scores better than an empty one.

Read the whole task before touching the keyboard. Requirements hide in the final sentence: "in namespace X", "without recreating", "save the output to ...", "using the context ...".

### Exam traps

- Skipping `use-context` on a task, or running it for the previous task's name.
- Creating objects in `default` or in a namespace left over from the last task.
- Passing `-n` and having the manifest say another namespace.
- Staying logged in to a node after finishing: the next `kubectl` fails or hits the wrong place.
- Editing a file and forgetting to `apply` it, or applying the old copy.
- Using `replace --force` on an object that the task says must not be recreated.
- Pasting into vim without `:set paste` and getting a staircase of indentation.
- Spending twenty minutes on one task worth a few percent.
- Stopping at "created" without checking that Pods are Running and the Service has endpoints.

### Do it fast

```bash
k config use-context <name from the task>
k config set-context --current --namespace=<ns>      # or -n on each command
k create deployment NAME --image=IMG --replicas=N --dry-run=client -o yaml > FILE
k apply -f FILE
k replace --force -f FILE                            # immutable field, recreation allowed
k delete pod NAME --now                              # no grace-period wait
k get pods -o jsonpath='{.items[*].metadata.name}' > /opt/answers/pods.txt
k explain pod.spec.containers --recursive | less
k api-resources | grep -i NAME
k -n NS get deploy,pod,svc,endpointslices ; k -n NS get events --sort-by=.lastTimestamp
```

Docs search terms: "kubectl cheat sheet", "kubectl quick reference", plus the object's name for any manifest you need.
