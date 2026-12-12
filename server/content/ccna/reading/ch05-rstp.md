### The idea
Classic STP (802.1D) is slow: up to **50 seconds** to recover. **RSTP** (802.1w) reacts in about a second. Cisco runs one tree per VLAN: **PVST+** (classic) or **Rapid PVST+** (rapid).

### States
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

Link types: **point-to-point** (full duplex) and **shared** (half duplex).

```
spanning-tree mode rapid-pvst
show spanning-tree vlan 10
```


### Also on the exam
- **PVST+ / Rapid PVST+** run one tree per VLAN. **MST (802.1s)** maps many VLANs to a few instances, which scales better with hundreds of VLANs.
- RSTP link types: **point-to-point** (full duplex, fast proposal/agreement) and **shared** (half duplex, falls back to timers). Edge ports skip both.
- RSTP sends BPDUs from every switch every hello (2 s); 3 missed hellos = neighbour lost.

> Exam traps: RSTP has 3 states, not 5. Rapid PVST+ still works with an old PVST+ switch, but that part falls back to slow timers.
