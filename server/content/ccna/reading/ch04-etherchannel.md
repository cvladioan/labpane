### The idea
**EtherChannel** bundles several physical links into one logical link (**Port-channel**). You get more bandwidth and redundancy, and STP sees one link instead of blocking all but one.

### Negotiation modes
| Protocol | Modes | Forms a bundle when… |
|---|---|---|
| **LACP** (IEEE 802.3ad, open) | active / passive | at least one side is **active** |
| **PAgP** (Cisco) | desirable / auto | at least one side is **desirable** |
| Static | on | both sides are **on** |

So: active+passive ✔, active+active ✔, passive+passive ✘, desirable+auto ✔, auto+auto ✘, on+active ✘ (never mix static with a protocol). LACP allows up to **8 active** links per bundle (more can wait as standby).

### Config
```
interface range gi0/1 - 2
 channel-group 1 mode active
interface port-channel 1
 switchport mode trunk
```
Configure trunk/VLAN settings on the **Port-channel**; they apply to the members.

### What must match on member ports
Speed, duplex, switchport mode (access/trunk), access VLAN or allowed VLANs and native VLAN. A mismatched port gets **suspended** `(s)` while the others stay bundled; fix the odd port so it matches.

Check with `show etherchannel summary`: `Po1(SU)` = layer 2, in use; member `(P)` = bundled; `(s)` = suspended; `(I)` = stand-alone; `(D)` = down. `show lacp neighbor` shows the LACP partner on each member.

A **layer 3** EtherChannel uses `no switchport` on members and the Port-channel, with the IP on the Port-channel.

**on + active**: the LACP side never hears LACP, so its ports stay stand-alone `(I)`, while the `on` side bundles anyway. This mismatch can cause a loop, which is why `on` (no checks) is risky.

### Load balancing
Per flow, by a hash of **MAC, IP or L4 port** fields: `port-channel load-balance src-dst-ip` (global); `show etherchannel load-balance` shows the method. One flow always uses one link, so one big transfer cannot exceed one link's speed.

### CDP and LLDP
Discover directly connected neighbours (name, platform, port, IP).
- **CDP**: Cisco, on by default. Sent every **60 s**, holdtime **180 s**. `show cdp neighbors`; add `detail` for the neighbour's IP address and IOS version. `no cdp run` turns it off globally, `no cdp enable` on one interface.
- **LLDP**: IEEE 802.1AB, usually off by default. Every **30 s**, holdtime **120 s**. `lldp run` globally; per interface `lldp transmit` / `lldp receive`. `show lldp neighbors`.
- In the neighbour table, **Local Intf** is your port and **Port ID** is the neighbour's port.
- CDP/LLDP reveal model, IOS version and IPs to anyone listening: turn them off on untrusted (user or Internet) ports.

> Exam trap: two passive (or two auto) sides never bundle. Each side must send LLDP for the other to see it.
