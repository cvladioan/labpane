### The idea
Redundant switch links create **loops**, and Ethernet frames have no TTL. A loop causes three problems: **broadcast storms**, **MAC table instability** (the same MAC flaps between ports) and **duplicate frames**. **Spanning Tree (STP)** builds a loop-free tree by blocking some ports, and unblocks them if a link fails.

### Step 1: elect the root bridge
Lowest **bridge ID** wins. Bridge ID = **priority** (default 32768 + VLAN ID) then **MAC** as a tie-breaker.
Set it on purpose: `spanning-tree vlan 10 root primary` or `spanning-tree vlan 10 priority 4096` (multiples of 4096).
`root primary` sets priority 24576, or 4096 below the current root's priority if 24576 would not win. `root secondary` sets 28672.

### Step 2: every other switch picks one root port
The port with the lowest **root path cost** (sum of port costs toward the root). Ties broken by: lowest neighbour bridge ID → lowest neighbour port priority → lowest neighbour port number.
**Port ID** = port priority (default **128**, steps of 16) + port number. Change it on the upstream switch with `spanning-tree vlan 10 port-priority 64`. Change a port's cost with `spanning-tree vlan 10 cost 10` (interface command; lower cost = more likely root port).

| Speed | Cost |
|---|---|
| 10 Mbps | 100 |
| 100 Mbps | 19 |
| 1 Gbps | 4 |
| 10 Gbps | 2 |

### Step 3: every link picks one designated port
On each link, the switch with the lowest root cost (then lowest bridge ID) gets the **designated** port. All ports on the root bridge are designated.

### Step 4: everything else blocks
A port that is neither root nor designated is **blocking** (RSTP calls it *alternate*).

### Example on the triangle
SW1 has the lowest bridge ID → root. SW2 and SW3 each pick their direct link to SW1 as root port (cost 4). On the SW2–SW3 link both have cost 4 to root; SW2 has the lower bridge ID, so SW2's port is designated and **SW3's port blocks**.


### Why it works this way
Redundant switch links are good for resilience, but Ethernet frames have no TTL, so a loop lets broadcasts circle forever and multiply until the network collapses (a broadcast storm), while MAC tables flap between ports. STP removes loops by building a tree: one root, and exactly one path from every switch to it. Electing a single root first gives every switch the same reference point. Each switch then keeps only its best path toward the root (root port), and each link keeps only one switch responsible for forwarding onto it (designated port). Any port that is neither would create a second path, so it blocks.

The tie-breakers exist so that every switch reaches the same answer independently: lowest root cost, then lowest sender bridge ID, then lowest sender port ID. No switch needs to be told the result; they all calculate it from the BPDUs.

### Worked example: a square with one slow link
Four switches in a square: SW1–SW2 1 Gbps, SW2–SW4 1 Gbps, SW1–SW3 1 Gbps, SW3–SW4 100 Mbps. Priorities are all 32768 + VLAN 1. MACs: SW1 lowest, then SW2, SW3, SW4. Short costs: 1 Gbps = 4, 100 Mbps = 19.

1. **Root bridge**: SW1 (lowest MAC with equal priority). All its ports are designated.
2. **Root ports**: SW2 via SW1 (cost 4). SW3 via SW1 (cost 4). SW4 has two paths: via SW2 = 4 + 4 = **8**, via SW3 = 4 + 19 = 23. SW4's root port is its port to SW2.
3. **Designated ports** on the remaining links: SW2–SW4 is SW2's side (SW2 is closer to the root, cost 4 vs 8). On SW3–SW4, SW3 advertises cost 4 and SW4 cost 8, so SW3's port is designated.
4. **Blocking**: SW4's port toward SW3.

Check with `show spanning-tree` on SW4: the port to SW2 shows `Root FWD`, the port to SW3 shows `Altn BLK`. If you wanted SW2 as root instead, set `spanning-tree vlan 1 priority 4096` on SW2 and the whole tree is recalculated.

### Also on the exam
- **Bridge ID (BID)** = priority (default 32768) + VLAN number (sys-id-ext) + MAC. Lowest BID wins root. Priority changes in steps of 4096.
- Port role tie-breakers, in order: lowest root path cost, lowest neighbour BID, lowest neighbour port priority, lowest neighbour port number.

> Exam traps: lowest wins everywhere. The root has no root port. Put the root on a core switch, not at the edge.
