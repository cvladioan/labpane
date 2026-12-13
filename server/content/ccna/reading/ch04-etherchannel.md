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

### Why it works this way
Two parallel links between switches should double the bandwidth, but STP sees a loop and blocks one of them. EtherChannel bundles the physical links into one logical port, so STP sees a single link and forwards on all members. If one member fails, traffic moves to the others without an STP recalculation.

The switch does not spread one frame over several links. It picks a member per flow with a hash of addresses (source/destination MAC or IP, depending on the setting), so frames of one conversation always arrive in order. That is why one big transfer between two hosts still uses only one member's bandwidth. All members must look identical (speed, duplex, VLANs, mode), otherwise the hash could send a frame down a link that treats it differently, so mismatched ports are suspended.

### Worked example: a bundle that will not form
SW1 Gi0/1-2 and SW2 Gi0/1-2 should form Po1 with LACP.

```
SW1# show etherchannel summary
Group  Port-channel  Protocol    Ports
------+-------------+-----------+---------------------------
1      Po1(SD)         LACP      Gi0/1(I)    Gi0/2(I)
```

1. `SD` means the port-channel is Layer 2 (S) and down (D). `I` on each member means "stand-alone": the port is up but never heard an LACP partner.
2. On SW2: `show run interface gi0/1` shows `channel-group 1 mode passive`. SW1 shows `mode passive` too. Passive only answers; two passive ends never start the negotiation.
3. Fix: set one side (or both) to `channel-group 1 mode active`.
4. After the fix the summary shows `Po1(SU)` and `(P)` on each member: bundled in the port-channel.

If instead a member showed `(s)` (suspended), compare its speed, duplex, trunk mode and allowed VLANs with the other members.
