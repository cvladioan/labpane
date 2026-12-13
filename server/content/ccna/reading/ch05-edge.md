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

### Why it works this way
STP protects against loops but assumes every port might lead to another switch, which makes PCs wait for 30 seconds before their port forwards. Long enough for DHCP to time out. PortFast tells the switch "only an end device is here", so the port forwards at once. That promise can be broken by someone plugging in a switch, which is what the guard features are for. BPDU guard enforces the promise: any BPDU on a PortFast port shuts it down (err-disabled). Root guard protects the design: a port may carry BPDUs but must never become the path to a better root, so a superior BPDU puts it in a blocking "root-inconsistent" state. Loop guard protects against a failed unidirectional link: if BPDUs stop arriving on a root or alternate port, the port does not turn to forwarding but goes "loop-inconsistent".

### Worked example: someone plugs a switch into a desk port
SW1 Gi0/7 is a user port with `spanning-tree portfast` and `spanning-tree bpduguard enable`. A user connects a small managed switch to it.

```
%SPANTREE-2-BLOCK_BPDUGUARD: Received BPDU on port Gi0/7 with BPDU Guard enabled. Disabling port.
%PM-4-ERR_DISABLE: bpduguard error detected on Gi0/7, putting Gi0/7 in err-disable state
SW1# show interfaces status err-disabled
Port      Name    Status          Reason
Gi0/7             err-disabled    bpduguard
```

1. The user's switch sent a BPDU. BPDU guard shut the port immediately, before any loop could form.
2. Remove the cause (unplug the small switch, or give the user a proper port).
3. Bring the port back with `shutdown` then `no shutdown`, or let `errdisable recovery cause bpduguard` do it after the interval (300 s by default).

If instead the port had root guard and the small switch had priority 0, Gi0/7 would show `ROOT_Inc` (blocking) and recover by itself once the superior BPDUs stopped.

### Also on the exam
- A port that goes up or down normally sends a **TCN** (topology change), which flushes MAC tables. PortFast (edge) ports do not cause TCNs.
