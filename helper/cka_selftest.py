#!/usr/bin/env python3
"""Self-test for the CKA cluster tasks (lab items and incidents) on a real kind cluster.

For each task: heal + setup (as a learner would get it), the checks must NOT all pass yet, then the
author's solution runs, then every check must pass (retried for up to --settle seconds).

  sudo python3 helper/cka_selftest.py                 # all tasks
  sudo python3 helper/cka_selftest.py c04-netpol k-   # tasks whose id starts with any of these
  sudo python3 helper/cka_selftest.py --report /tmp/cka-selftest.json

Run it from a checkout after `sudo helper/install.sh` (it uses /opt/labpane/labs/cka-cluster by default and
the cluster the helper built). Prints one line per task and a summary; exit code 1 when any task fails.
"""
import argparse
import glob
import json
import os
import re
import subprocess
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import labpane_helper as h  # noqa: E402


def run_check(c):
    argv = h.allowed_check(c["command"])
    if not argv:
        return False, "check not allowed"
    try:
        r = subprocess.run([h.DOCKER, "exec", *h.kind_env(c["node"]), h.kind_container(c["node"]), *argv],
                           capture_output=True, text=True, timeout=45)
        out = r.stdout + r.stderr
    except subprocess.TimeoutExpired:
        out = "(timed out)"
    hit = re.search(c["expect"], out, re.M) is not None
    return (not hit) if c.get("absent") else hit, out[-400:]


def all_checks(checks):
    res = [run_check(c) for c in checks]
    return all(ok for ok, _ in res), res


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("prefixes", nargs="*")
    ap.add_argument("--lab-dir", default=os.path.join(h.LABS_DIR, "cka-cluster"))
    ap.add_argument("--settle", type=int, default=120, help="seconds to wait for checks to pass after the solution")
    ap.add_argument("--report", default="")
    a = ap.parse_args()
    tests = sorted(glob.glob(os.path.join(a.lab_dir, "tasks", "*.test.json")))
    tasks = [json.load(open(f)) for f in tests]
    if a.prefixes:
        tasks = [t for t in tasks if any(t["id"].startswith(p) for p in a.prefixes)]
    dep = h.kind_deploy(a.lab_dir)
    if not dep.get("ok"):
        print("cluster deploy failed:\n" + dep.get("output", ""))
        return 2
    results = []
    for i, t in enumerate(tasks, 1):
        t0 = time.time()
        r = {"id": t["id"], "source": t["source"]}
        setup = h.kind_task(a.lab_dir, t["id"])
        if not setup.get("ok"):
            r.update(status="SETUP-FAIL", detail=(setup.get("error", "") + "\n" + setup.get("output", ""))[-1500:])
        else:
            before, _ = all_checks(t["checks"])
            if before:
                r.update(status="NO-GUARD", detail="all checks pass before the solution")
            sol_out = []
            failed = False
            for node in ("worker", "controlplane"):
                for line in t["solution"].get(node, []):
                    code, out = h.node_script(node, line, 900, prefix="set -eo pipefail\n")
                    sol_out.append(f"[{node}] $ {line[:200]}\n{out[-600:]}")
                    if code != 0:
                        failed = True
                        break
                if failed:
                    break
            if failed:
                r.update(status="SOLUTION-FAIL", detail="\n".join(sol_out)[-2000:])
            else:
                end = time.time() + a.settle
                while True:
                    ok, res = all_checks(t["checks"])
                    if ok or time.time() > end:
                        break
                    time.sleep(5)
                if ok:
                    r.setdefault("status", "PASS")
                else:
                    r.update(status="CHECK-FAIL", detail="\n".join(
                        f"{'ok ' if o else 'BAD'} {c['label']}: {c['command']}\n    {out.strip()[-300:]}" for c, (o, out) in zip(t["checks"], res)))
        r["seconds"] = round(time.time() - t0)
        results.append(r)
        print(f"[{i}/{len(tasks)}] {r['status']:<13} {r['seconds']:>4}s  {t['id']}", flush=True)
        if r["status"] != "PASS" and r.get("detail"):
            print("      " + r["detail"].replace("\n", "\n      ")[:1500], flush=True)
        if a.report:
            json.dump(results, open(a.report, "w"), indent=1)
    by = {}
    for r in results:
        by[r["status"]] = by.get(r["status"], 0) + 1
    print("summary:", ", ".join(f"{k} {v}" for k, v in sorted(by.items())))
    # Leave the cluster healed for learners.
    h.node_script("worker", "bash /usr/local/lib/labpane/heal.sh node", 300, prefix="")
    h.node_script("controlplane", "bash /usr/local/lib/labpane/heal.sh node && bash /usr/local/lib/labpane/heal.sh cluster", 600, prefix="")
    return 0 if by.get("PASS", 0) == len(results) else 1


if __name__ == "__main__":
    sys.exit(main())
