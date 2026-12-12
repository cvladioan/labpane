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


### Also on the exam
- **Bridge ID (BID)** = priority (default 32768) + VLAN number (sys-id-ext) + MAC. Lowest BID wins root. Priority changes in steps of 4096.
- Port role tie-breakers, in order: lowest root path cost, lowest neighbour BID, lowest neighbour port priority, lowest neighbour port number.

> Exam traps: lowest wins everywhere. The root has no root port. Put the root on a core switch, not at the edge.
