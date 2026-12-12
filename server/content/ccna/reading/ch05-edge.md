### The idea
Access ports to PCs should come up immediately, and users should not be able to break STP by plugging in a switch. Four features handle this.

### PortFast
The port skips listening/learning and **forwards at once**. Only for ports to end devices (an RSTP "edge port").
```
interface fa0/1
 spanning-tree portfast
```
or globally for all access ports: `spanning-tree portfast default`. For a trunk to a server or hypervisor (not a switch): `spanning-tree portfast trunk`.

### BPDU guard
If a **BPDU arrives** on the port (someone plugged in a switch), the port goes **err-disabled**. Use it together with PortFast.
```
 spanning-tree bpduguard enable
```
Globally for all PortFast ports: `spanning-tree portfast bpduguard default`. List err-disabled ports and why: `show interfaces status err-disabled`.
Recover with `shutdown` / `no shutdown` (after removing the switch, or it err-disables again at the next BPDU), or automatically with `errdisable recovery cause bpduguard` (default every 300 s).

### Root guard
On **designated ports facing other switches** that must never become root: `spanning-tree guard root`. If a **superior BPDU** arrives (a better root), the port goes **root-inconsistent** (blocked) until the superior BPDUs stop. It does not err-disable.

### Loop guard
On root and alternate ports: `spanning-tree guard loop`. If BPDUs **stop arriving** (for example, a one-way fibre), the port goes **loop-inconsistent** instead of moving to forwarding and creating a loop. **UDLD** also detects one-way links.

### BPDU filter (older v1.1 blueprint; know what it does)
Stops sending and ignores BPDUs. On an interface it effectively turns STP off for that port: risky.

| Feature | Where | Trigger | Action |
|---|---|---|---|
| BPDU guard | Access ports | Any BPDU | err-disable |
| Root guard | Downlinks to other switches | Superior BPDU | Block (root-inconsistent) |
| Loop guard | Root/alternate ports | BPDUs stop | Block (loop-inconsistent) |

> Exam trap: BPDU guard err-disables, root guard only blocks while the problem lasts.

### Also on the exam
- A port that goes up or down normally sends a **TCN** (topology change), which flushes MAC tables. PortFast (edge) ports do not cause TCNs.
