# Writing CKA content for Labpane

This is the brief for everyone who writes a CKA module (people and Claude agents alike).
Read it whole before writing. Everything is in your own words: never copy text, questions or
task wording from KodeKloud, killer.sh, Killercoda, Udemy courses, GitHub study repos or the
Kubernetes docs. Facts are facts; phrasing and scenarios must be original.

## The exam we prepare for

- Certified Kubernetes Administrator, curriculum v1.37 (CNCF, current December 2026). Kubernetes v1.37 in the exam.
- 2 hours, performance-based: 15 to 20 tasks solved in real clusters from a Linux terminal (PSI remote desktop).
  Pass mark 66%. Each task names a context to use and often a node to `ssh` into. Only `k` (alias for kubectl)
  and bash completion are pre-set; each task is a fresh SSH session, so aliases you add do not carry over.
- One browser tab with kubernetes.io/docs, kubernetes.io/blog, helm.sh/docs and github.com/kubernetes.
- Domains and weights (exam tag prefix in brackets):
  - [1] Storage 10%: 1.1 storage classes and dynamic provisioning; 1.2 volume types, access modes, reclaim policies; 1.3 PVs and PVCs.
  - [2] Troubleshooting 30%: 2.1 clusters and nodes; 2.2 cluster components; 2.3 monitor resource usage; 2.4 container output streams; 2.5 services and networking.
  - [3] Workloads and scheduling 15%: 3.1 deployments, rolling updates, rollbacks; 3.2 ConfigMaps and Secrets; 3.3 workload autoscaling; 3.4 self-healing primitives; 3.5 Pod admission and scheduling (limits, node affinity ...).
  - [4] Cluster architecture, installation and configuration 25%: 4.1 RBAC; 4.2 prepare infrastructure; 4.3 kubeadm clusters; 4.4 cluster lifecycle; 4.5 HA control plane; 4.6 Helm and Kustomize; 4.7 extension interfaces (CNI, CSI, CRI); 4.8 CRDs and operators.
  - [5] Services and networking 20%: 5.1 Pod connectivity; 5.2 Network Policies; 5.3 Service types and endpoints; 5.4 Gateway API; 5.5 Ingress controllers and resources; 5.6 CoreDNS.
- Since the February 2025 refresh the exam leans on Helm, Kustomize, the Gateway API, CRDs/operators and the
  extension interfaces, and troubleshooting tasks are long (broken kubelet, broken static Pod, Service with no
  endpoints). Candidates report killer.sh as harder than the real exam but the closest in style.

## How Labpane teaches a module

Read (lesson) → short tutor discussion → about 100 fixed practice items, easy to hard → Incidents (broken-cluster
tickets) → Prove it (12 held-out items). The learner wants volume for repetition: do not trim. Questions are fixed
and stored; nothing is generated live.

The practice ladder: level 1 recall, 2 apply, 3 read/build, 4 troubleshoot. A module unlocks the next level at 80%.
Target mix per module: L1 ~15%, L2 ~35%, L3 ~30%, L4 ~20%. Single-answer MCQ at most 25% of items. Use every
shape: recall, predict, explain, diagnose, justify, compare, order, fix, teach, build.

Because the exam is hands-on, favour items that make the learner produce something: the exact kubectl command
(short, kind `kubectl`), the YAML field or line that fixes a manifest, the output they expect, the order of steps,
and real lab tasks on the live cluster.

## Files you write for module `<id>` (all under `server/content/cka/`)

1. `reading/<id>.md`: the lesson.
2. `items/<id>.yaml`: the practice items (`items:` list), lab tasks included.
3. `flashcards/<id>.txt`: at least 30 cards.
4. `proveit/<id>.yaml`: exactly 12 held-out items.
5. `incidents/<id>.yaml`: broken-cluster tickets (3 to 6, see below).

Never touch files of other modules, `course/*.yaml`, code or docs. Run the validator when done (below) and fix
every error it reports.

### 1. The lesson (`reading/<id>.md`)

- 1,200 to 2,000 words. Start straight with `### ` sections (no `#`/`##` title). 5 to 9 sections.
- Teach the idea first, then how it works, then the exam-ready commands and a minimal manifest, then traps.
  Close with a `### Exam traps` section and a `### Do it fast` section (the imperative commands and the doc page
  to search for).
- Code blocks: ```` ```yaml ```` and ```` ```bash ````. Only fields and flags that exist in Kubernetes v1.37.
- Every practice item's `read:` must be the exact text of one `### ` heading (without the `### `).
- Only test what the lesson teaches (or clearly marks as "Also on the exam").

### 2. Practice items (`items/<id>.yaml`)

```yaml
items:
  - id: a1            # unique within the module: letters+digits only
    type: mcq         # mcq | multi | short | order | match | free | lab
    level: 2          # 1..4
    shape: predict    # recall predict explain diagnose justify compare order fix teach build
    concept: rollout-strategy   # short kebab id of the idea; reuse it across items on the same idea
    read: Rolling updates       # exact lesson heading
    prompt: ...       # markdown; put exhibits (kubectl output, YAML, events) in fenced code blocks
    ...type fields...
    explain: ...      # why the answer is right, in 1-3 sentences, plus the takeaway
```

Type fields:

- `mcq`: `options` (3-5, the RIGHT option FIRST, shuffled at load), `answer: 0`, `notes` (one per option, same
  order; '' for the right one, otherwise the misconception behind that wrong pick). The right option must not be
  the longest by far: keep it within 1.3x of the longest wrong option. No "all of the above".
- `multi`: like mcq with `answer: [0, 1]` (indexes in written order); say "(Choose two.)" in the prompt.
- `short`: `kind` + `answer` (a list of accepted answers). Quoted arguments (`-p '{"spec":...}'`) are split like a
  shell splits them, so quoting style does not matter, but JSON spacing does: avoid patch answers, or list forms.
  - `kind: kubectl`: a kubectl command. Graded token-wise: `kubectl`/`k` prefix optional, resource short names
    (deploy, po, svc, ns, cm, sa, no, pv, pvc, ds, sts, rs, ing, netpol, cj, hpa, pdb, sc, crd, ep ...) and plural
    forms match, flag order is free, `-n x` = `--namespace x` = `--namespace=x`, `--flag v` = `--flag=v`.
    List each genuinely different valid form (e.g. `create deployment` vs `create deploy` is automatic; `scale`
    vs `patch` is not). Ask for one command, state every value the command needs (names, namespace, image),
    and say "imperative" or "one command" when YAML would also work.
  - `kind: text`: a word, field name, path or value (compared case-insensitive, spaces collapsed).
  - `kind: number`: a number.
- `order`: `steps:` in the right order (4-7 steps). Shown shuffled.
- `match`: `pairs: [[left, right], ...]` (3-6 pairs).
- `free`: `rubric:` what a good answer contains (graded by the tutor or self-graded). At most 5 per module.
- `parts`: any item can be a chain on one exhibit: give the shared `prompt` and `parts:` (2-4 steps, each with its
  own `type`, `prompt`, answer fields and `explain`).
- `lab`: a task on the live cluster (next section).

Quality rules:
- At least 8 items with an exhibit (real-looking kubectl output, YAML, events, logs) that the learner must read.
- Distractors are real mistakes people make, not nonsense.
- No two items test the same fact the same way. Vary names, namespaces, images, numbers.
- Short-answer prompts must make the answer unique (say which namespace, the image tag, "one command").
- Keep exhibits faithful to real v1.37 output formats (column names of `kubectl get`, event reasons, status words).
- YAML safety: quote any string containing `: ` or starting with `` ` ``, `*`, `&`, `!`, `{`, `[`, `%`, `@`, or
  containing ` #`. Prefer block scalars (`prompt: |`) for anything multi-line.

### Lab tasks (type `lab`)

The learner gets a real kind cluster (Kubernetes v1.37.0) and a root shell on its nodes:

- Cluster `cka`, two nodes: `cka-control-plane` (control plane, keeps its NoSchedule taint) and `cka-worker`.
- Node names for `start:`, `setup`, `solution` and `checks`: `controlplane` and `worker`.
- containerd runtime, systemd, kubelet, kubeadm, kubectl, crictl on both nodes. On `controlplane` kubectl uses
  `/etc/kubernetes/admin.conf`; `k` alias and completion are set. `etcdctl`, `etcdutl` and `helm` are installed on
  `controlplane`. `/opt/upgrade/v1.37.4/` holds kubeadm, kubelet and kubectl v1.37.4 binaries for the upgrade task.
- kindnet CNI (enforces NetworkPolicy), kube-proxy (iptables), CoreDNS, metrics-server (`kubectl top` works),
  local-path provisioner with default StorageClass `standard` (WaitForFirstConsumer, Delete).
- Traefik as ingress and Gateway controller: IngressClass `traefik`, GatewayClass `traefik`, Gateway API v1
  standard CRDs. No cloud load balancer: LoadBalancer Services stay `<pending>`.
- Images preloaded (use only these): `nginx:1.27-alpine`, `nginx:1.28-alpine`, `busybox:1.37`,
  `httpd:2.4-alpine`, `redis:7-alpine`, `registry.k8s.io/e2e-test-images/agnhost:2.53`.
- Local Helm charts: `/opt/charts/webapp` (a small nginx chart: values `replicaCount`, `image.tag`, `service.type`,
  `service.port`) and its packaged versions `/opt/charts/webapp-1.0.0.tgz` and `/opt/charts/webapp-1.1.0.tgz`.
  No internet repos in tasks.
- Exam-style answers to write go in `/opt/answers/` on controlplane (the directory exists).

A lab item:

```yaml
  - id: lab3
    type: lab
    level: 3
    shape: build
    concept: rollout-strategy
    read: Rolling updates
    lab: cka-cluster
    start: controlplane
    prompt: |
      In namespace `shop`, the Deployment `cart` runs `nginx:1.27-alpine`. Update it to `nginx:1.28-alpine`
      so that at most one extra Pod exists during the rollout and no Pod is ever unavailable.
    setup:
      controlplane: |
        fresh_ns shop
        k -n shop create deployment cart --image=nginx:1.27-alpine --replicas=3
        wait_rollout shop deploy/cart
    solution:
      controlplane:
        - k -n shop patch deploy cart -p '{"spec":{"strategy":{"rollingUpdate":{"maxSurge":1,"maxUnavailable":0}}}}'
        - k -n shop set image deploy/cart nginx=nginx:1.28-alpine
        - k -n shop rollout status deploy/cart --timeout=90s
    checks:
      - node: controlplane
        command: kubectl -n shop get deploy cart -o jsonpath={.spec.template.spec.containers[0].image}
        expect: '^nginx:1\.28-alpine$'
        label: cart runs nginx:1.28-alpine
      - node: controlplane
        command: kubectl -n shop get deploy cart -o jsonpath={.spec.strategy.rollingUpdate.maxUnavailable}
        expect: '^0$'
        label: maxUnavailable is 0
    hints:
      - The strategy lives under spec.strategy.rollingUpdate.
      - kubectl set image changes the image and starts the rollout.
    explain: Setting maxUnavailable 0 and maxSurge 1 makes the rollout add one new Pod before removing an old one.
```

Rules for lab tasks:
- `setup` runs as root inside the node with bash `set -euo pipefail`, before the learner starts. Helpers available:
  - `k ...` = kubectl (controlplane only); `fresh_ns NAME [NAME...]` deletes and recreates namespaces (labels them
    `labpane/task=1` so they are cleaned up later); `wait_rollout NS deploy/NAME`; `wait_pod NS NAME`;
    `wait_for SECONDS CMD...` (retry until CMD succeeds).
  - Before every task the cluster is healed automatically: task namespaces deleted, nodes uncordoned, extra taints
    removed, static Pod manifests, `/var/lib/kubelet/config.yaml`, kubelet drop-ins, `/etc/containerd/config.toml`,
    `/etc/kubernetes/*.conf`, the `coredns` and `kube-proxy` ConfigMaps and Deployments restored and services
    started. A task may only break things in that list or inside its own namespaces. Never touch etcd data
    directories, never delete nodes, never change `/etc/kubernetes/pki` (copy certs elsewhere instead).
  - Keep setup under 60 seconds. Wait for what the task needs to exist.
  - Order: the `worker` script runs first, then the `controlplane` script. The heal restores the whole
    `/etc/systemd/system/kubelet.service.d/` directory (stray files removed), `/var/lib/kubelet/kubeadm-flags.env`
    and `/var/lib/kubelet/config.yaml` on both nodes, and removes node labels and annotations under `labpane/`.
  - `start:` is the node whose terminal opens first: the node the learner has to work on (`worker` for a worker
    fault), otherwise `controlplane`.
- `solution` is a list of shell lines run as root inside the node (`controlplane` and/or `worker`), used by the
  automated self-test: setup → checks must FAIL → solution → checks must PASS. Make the solution complete and
  non-interactive (no `kubectl edit`; use `patch`, `apply -f - <<EOF`, `sed -i`, `set`, `scale` ...). Wait for
  rollouts where checks depend on them.
- `checks` (2-5): each runs ONE command on a node and matches `expect` (a JavaScript/Python regex, multiline) against
  its output; `absent: true` inverts. Checks test the outcome, accept every valid way of solving, and include a
  guard so the task is not passed before the learner does anything. Allowed check commands (anything else is
  refused):
  - `kubectl` with: get, describe, logs, top, auth can-i, auth whoami, version, api-resources, explain,
    config view|get-contexts|current-context, rollout status|history, events, and `exec POD [-n NS] [-c C] -- CMD`
    where CMD is one of cat, ls, env, printenv, wget, nslookup, nc, getent, id. `--kubeconfig PATH` and `--as` are
    allowed. Use `-o jsonpath=...` or `-o custom-columns=...` to make the output easy to match.
  - `helm` list|status|get|history; `etcdctl`/`etcdutl` (snapshot status, endpoint, member list);
    `crictl` ps|pods|images|inspect; `cat`, `ls`, `stat`, `grep`, `head`, `tail`, `wc`, `sha256sum`, `test`;
    `systemctl` is-active|is-enabled|status|cat; `sysctl NAME`; `openssl x509 ... -noout ...`;
    `kubeadm certs check-expiration`; `kubelet --version`.
  - No pipes, redirects, `;`, `&&`, `$()` or globs: the command is split like a shell would split it and run without
    a shell. Quote jsonpath with spaces: `-o jsonpath='{.items[*].metadata.name}'`.
- Prompts read like exam tasks: name the namespace and every object, say exactly what done looks like, and where an
  answer file goes (`/opt/answers/<something>.txt`).
- Lab tasks per module: 10-16 in hands-on modules, 5-8 in concept modules (architecture, infra, HA, pod network,
  exam skills). Most are level 3 (build) or 4 (fix a broken object). Count them in the ~100.

### 3. Flashcards (`flashcards/<id>.txt`)

First line `# <module title>`, then one card per line: `front :: back`. At least 30. Include command cards
(`Scale deploy web to 5 :: kubectl scale deploy web --replicas=5`), field cards, output-reading cards and
"which one?" cards. Backticks for commands.

### 4. Prove it (`proveit/<id>.yaml`)

```yaml
# Prove it: held-out items for <id>. Never shown in practice, exams or flashcards.
items:
  - id: p1
    ...
```
Exactly 12 items, ids p1..p12, all level 3-4, situations the practice items do not use. Exactly 2 `free` items
with `shape: explain` or `teach` and `points:` (3-4 key points a good explanation makes) instead of `rubric`.
The rest auto-graded (mcq, multi, short, order). No lab items here.

### 5. Incidents (`incidents/<id>.yaml`)

SadServers-style tickets on the live cluster: the learner gets only the complaint, a clock and up to 3 hints.

```yaml
module: c04-services
incidents:
  - id: k-svc-wrong-port         # globally unique: start with k-, kebab-case
    title: Checkout returns connection refused
    level: medium                # easy (10 min) | medium (15-20) | hard (25-35)
    minutes: 15
    lab: cka-cluster
    start: controlplane
    ticket: |
      The checkout team says `http://checkout.shop` answers "connection refused" from other Pods since this morning's
      change. The Pods themselves are running. Make the Service work again without recreating the Pods.
    setup:
      controlplane: |
        fresh_ns shop
        ...
    checks: [ ...same rules as lab checks; test the symptom is gone... ]
    hints: [three hints, vague to specific]
    cause: The root cause in one or two sentences.
    find: How a good engineer finds it, with the commands.
    solution:
      controlplane:
        - ...
```

Rules: a different root cause per incident (in the module and across the course: prefix your ids with the module's
topic), realistic tickets that describe symptoms only, checks that test the outcome and accept any valid fix, a
guard check against shortcuts (e.g. the Pods must not be recreated: compare a uid you set as an annotation, or check
the original object still exists). Same setup/heal limits as lab tasks. Count: 3-6 per module (2-3 in c03-ha and
c01-architecture).

## Checking your work

From `server/`: `npx tsx src/tools/cka-validate.ts <module-id>` prints the counts (items by type, level, shape,
lab tasks, cards, Prove it, incidents) and every rule broken. Fix all errors. Warnings are judgment calls: fix them
unless you have a reason.

## Hands-on mock exams (`exams/<id>.yaml`)

A hands-on mock exam is like the real CKA: 17 tasks on the live cluster in 120 minutes, partial
credit per check, pass mark 66%. All 17 setups run back to back after ONE heal at the start, and
every check runs once at the end. So the tasks must coexist:

- Task `tN` of exam `eM` owns only namespaces named `em-tn-<word>` (e.g. `e3-t7-shop`), made with
  `fresh_ns`, and cluster-scoped objects named `em-tn-...` (ClusterRoles, PVs, StorageClasses, CRDs
  use group `em-tn.example.com`, PriorityClasses...). Answer files are `/opt/answers/em-tn-*.txt`.
- No setup may change anything shared: no cordon, taint or label on nodes, no change to CoreDNS,
  kube-proxy, kindnet, the default StorageClass, the API server, scheduler, controller manager,
  etcd, kubelet or containerd config. No task may make a node NotReady or stop a control plane
  component. (Breaking the cluster itself belongs to Incidents.) The learner's solution must not
  need such a change either.
- Node-level tasks are fine when they only add things: write a static Pod manifest for a new Pod,
  take an etcd snapshot to a given path, read certificate dates, inspect containers with crictl,
  write a sysctl drop-in under `/etc/sysctl.d/em-tn.conf`, read kubelet settings, etc.
- Each setup finishes in under 60 s (no long waits; `wait_rollout` only when the task needs a
  running workload to start from).
- Domain mix per exam (17 tasks, weights in percent summing to 100):
  Troubleshooting 30 (about 5 tasks, all namespaced: broken Deployments, Services, probes,
  NetworkPolicies, RBAC, PVCs, Jobs, DNS lookups from Pods, static Pod on the worker that fails),
  Cluster architecture 25 (about 4: RBAC, Helm, Kustomize, CRDs/operators, etcd backup,
  kubeadm tokens/certs reading, CRI/CNI/CSI questions answered into files),
  Services and networking 20 (3-4: Services, NetworkPolicy, Ingress, Gateway API with HTTPRoute,
  Ingress to Gateway migration), Workloads and scheduling 15 (2-3: Deployments, rollouts, HPA,
  ConfigMaps/Secrets, affinity/tolerations via Pod spec only, PriorityClass, resources),
  Storage 10 (2: PV/PVC/StorageClass, volume mounts, expand a claim).
- At least 4 tasks per exam combine two topics (e.g. Helm chart that installs a CRD, Ingress
  converted to a Gateway + HTTPRoute, a Deployment that needs a ConfigMap, a Secret and a PVC).
- Write tasks like the real exam: a short context line, then exact deliverables with names,
  namespaces, ports, file paths. No hints in the task text. Difficulty like the real 2026 exam
  (similar to killer.sh, a bit easier).
- Never reuse a scenario from practice items, Prove it or incidents of any module (grep the
  content folder for your names and ideas).

```yaml
exam: e1
title: Hands-on mock exam 1
minutes: 120
tasks:
  - id: t1
    domain: troubleshooting        # storage | troubleshooting | workloads | cluster | networking
    weight: 7                      # percent of the exam; all weights sum to 100
    title: Fix the checkout API    # short label for the task list
    task: |
      Namespace `e1-t1-shop` ... (markdown, exact deliverables)
    setup:
      controlplane: |
        fresh_ns e1-t1-shop
        k -n e1-t1-shop apply -f - <<'YAML'
        ...
        YAML
      worker: |                    # optional; runs before controlplane
    solution:
      controlplane:
        - k -n e1-t1-shop set image deploy/api api=nginx:1.27-alpine
    checks:                        # same rules as lab checks; read-only allow-listed commands
      - node: controlplane
        command: kubectl -n e1-t1-shop get deploy api -o jsonpath={.status.readyReplicas}
        expect: '^3$'
        label: three replicas ready
        points: 2                  # optional, default 1; the task's score = weight x points passed / points total
    explain: |
      How to solve it, and what to check (shown after the exam).
```

Every exam must have exactly 17 tasks, ids t1..t17, weights summing to 100, a guard (at least one
check fails right after setup), and checks that accept valid alternative solutions.
Validate with `npx tsx src/tools/cka-validate.ts --exams`.
