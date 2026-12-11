### The idea
**EtherChannel** bundles several physical links into one logical link (**Port-channel**). You get more bandwidth and redundancy, and STP sees one link instead of blocking all but one.

### Negotiation modes
| Protocol | Modes | Forms a bundle when… |
|---|---|---|
| **LACP** (IEEE 802.3ad, open) | active / passive | at least one side is **active** |
| **PAgP** (Cisco) | desirable / auto | at least one side is **desirable** |
| Static | on | both sides are **on** |

So: active+passive ✔, active+active ✔, passive+passive ✘, on+active ✘ (never mix static with a protocol).

### Config
```
interface range gi0/1 - 2
 channel-group 1 mode active
interface port-channel 1
 switchport mode trunk
```
Configure trunk/VLAN settings on the **Port-channel**; they apply to the members.

### What must match on member ports
Speed, duplex, switchport mode (access/trunk), access VLAN or allowed VLANs and native VLAN. A mismatched port gets **suspended**.

Check with `show etherchannel summary`: `Po1(SU)` = layer 2, in use; member `(P)` = bundled; `(s)` = suspended; `(I)` = stand-alone.

A **layer 3** EtherChannel uses `no switchport` on members and the Port-channel, with the IP on the Port-channel.

### CDP and LLDP
Discover directly connected neighbours (name, platform, port, IP).
- **CDP**: Cisco, on by default. `show cdp neighbors [detail]`.
- **LLDP**: IEEE standard, often off by default. `lldp run`, then `show lldp neighbors`.

> Exam trap: two passive (or two auto) sides never bundle.
