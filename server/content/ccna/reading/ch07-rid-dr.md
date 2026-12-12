### The idea
Each OSPF router has a **router ID** (its name in the LSDB). On multi-access links like Ethernet, routers elect a **DR** and **BDR** to cut down on flooding.

### Router ID: how it is chosen
1. The `router-id` command (best practice).
2. Else the **highest loopback** IP.
3. Else the **highest active interface** IP.

It is picked when OSPF starts; changing it needs `clear ip ospf process`. Loopbacks are used because they never go down. Two routers with the same RID → adjacency problems and `DUP_RTRID` log messages.

### DR and BDR
On a **broadcast** segment (Ethernet), all routers become FULL only with the DR and BDR. Other routers (**DROTHERs**) stay in **2-WAY** with each other – that is normal.
Election: highest **interface priority** (default 1, range 0–255) → then highest **router ID**. Priority **0** = never DR/BDR.

**No pre-emption**: a better router that joins later does not take over. The election runs again only if the DR fails (the BDR becomes DR) or the processes restart.

### Neighbour states
Down → Init → **2-Way** → ExStart → Exchange → Loading → **Full**.
- Init: I hear you, but you do not list me yet (one-way).
- 2-Way: we see each other (DR election happens here).
- Full: databases synchronised.

### Network types
| Type | DR/BDR? | Default on |
|---|---|---|
| Broadcast | Yes | Ethernet |
| Point-to-point | No | Serial, or `ip ospf network point-to-point` |

On a router-to-router Ethernet link, point-to-point is cleaner: no election, faster adjacency.

`show ip ospf neighbor` → `FULL/DR` means the **neighbour** is the DR.

### Also on the exam
- Only router (type 1) and network (type 2) LSAs exist in a single area; the DR creates the type 2 LSA for its segment.
- DR/BDR elections happen on broadcast and NBMA networks only, not on point-to-point links.
- If one end of a link is point-to-point and the other broadcast, they may still reach FULL, but each describes the link differently in its LSA, so SPF can drop routes. Keep network types matched.
