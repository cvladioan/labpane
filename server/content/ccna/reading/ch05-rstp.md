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


### Also on the exam
- **PVST+ / Rapid PVST+** run one tree per VLAN. **MST (802.1s)** maps many VLANs to a few instances, which scales better with hundreds of VLANs.
- Shared links fall back to timers; edge ports skip the handshake.
- RSTP sends BPDUs from every switch every hello (2 s); 3 missed hellos = neighbour lost.

> Exam traps: RSTP has 3 states, not 5. Rapid PVST+ still works with an old PVST+ switch, but that part falls back to slow timers.
