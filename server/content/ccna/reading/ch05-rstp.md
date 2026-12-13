### The idea
Classic STP (802.1D) is slow: up to **50 seconds** to recover. **RSTP** (802.1w) reacts in about a second. Cisco runs one tree per VLAN: **PVST+** (classic) or **Rapid PVST+** (rapid). Because each VLAN has its own tree, you can make SW1 root for VLAN 10 and SW2 root for VLAN 20 so both uplinks carry traffic.

### BPDUs
In 802.1D the **root** sends a Hello BPDU every **2 s** (hello time); the other switches relay it out their designated ports. If a switch hears no BPDU for **max age** (20 s), it assumes the path to the root failed.

### States
802.1D has five states: **blocking, listening, learning, forwarding** (and **disabled**). A blocking/discarding port **drops data frames and learns no MACs**, but still receives BPDUs, so it notices when it must take over.

| 802.1D state | RSTP state | Forwards data? | Learns MACs? |
|---|---|---|---|
| Disabled / Blocking / Listening | **Discarding** | No | No |
| Learning | Learning | No | Yes |
| Forwarding | Forwarding | Yes | Yes |

802.1D timers: hello 2 s, forward delay 15 s (listening + learning = 30 s), max age 20 s.

### Roles
- **Root port**, **designated port** – same as classic STP.
- **Alternate port** – a backup path to the root (blocked). Becomes root port instantly if the root port fails.
- **Backup port** – a backup to a designated port on a shared segment (rare).

### Why RSTP is fast
- On **point-to-point** (full duplex) links, switches use a **proposal/agreement** handshake instead of waiting for timers.
- **Edge ports** (PortFast) go straight to forwarding.
- Alternate ports are pre-computed, so a failover does not need a new election.
- After a change, MAC entries on non-edge ports are flushed quickly.

Link types: **point-to-point** (full duplex) and **shared** (half duplex). If a full-duplex link shows as shared, fix the duplex or force it with `spanning-tree link-type point-to-point`.

```
spanning-tree mode rapid-pvst
show spanning-tree vlan 10
show spanning-tree summary      (mode, and which features are on)
```
In `show spanning-tree`, **Role** is Root / Desg / Altn / Back, **Sts** is FWD / BLK / LRN, **Type** is P2p, Shr or Edge. `Altn BLK` = an alternate port, discarding.


### Why it works this way
Classic STP converges slowly because it is cautious: a port that might create a loop has to wait through listening and learning (15 + 15 seconds) and, after an indirect failure, up to 20 seconds of max age before even starting. RSTP (802.1w) keeps the same election, but replaces timers with a handshake. A designated port proposes, the neighbour agrees after making sure it has no other forwarding path toward the root (sync), and the link forwards within a second or so.

RSTP also pre-computes backups. An alternate port is a ready-made second path to the root, so when the root port fails it moves to forwarding at once. Edge ports (PortFast) skip the handshake completely because a PC cannot create a loop. The handshake only works on point-to-point full-duplex links, which is why link type matters.

### Worked example: what happens when SW4's root port fails
Same square as in the election lesson, with RSTP running. SW4's root port goes to SW2; its port to SW3 is the alternate (discarding).

| Time | Event |
|---|---|
| 0 s | The SW2–SW4 cable is cut. SW4 sees its root port go down. |
| ~0 s | SW4 promotes its alternate port (toward SW3) to root port and moves it straight to forwarding. |
| < 1 s | SW4 sends a topology change; switches flush MAC entries learned on non-edge ports, so frames for moved hosts are flooded briefly and relearned. |
| Total | About 1 second of disruption. |

With classic 802.1D, SW4 would detect the direct failure at once but the former blocking port would still go through listening (15 s) and learning (15 s): about 30 seconds without traffic. With an indirect failure it could be 50 seconds. That difference is why RSTP (or Rapid PVST+ on Cisco) is the default choice today.

### Also on the exam
- **PVST+ / Rapid PVST+** run one tree per VLAN. **MST (802.1s)** maps many VLANs to a few instances, which scales better with hundreds of VLANs.
- Shared links fall back to timers; edge ports skip the handshake.
- RSTP sends BPDUs from every switch every hello (2 s); 3 missed hellos = neighbour lost.

> Exam traps: RSTP has 3 states, not 5. Rapid PVST+ still works with an old PVST+ switch, but that part falls back to slow timers.
