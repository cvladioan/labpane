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

### Why it works this way
Every OSPF router needs a unique name in the database, and that is the router ID. It is chosen once when the process starts (manual setting, else the highest loopback, else the highest active interface IP) and kept until the process restarts, so the map stays stable even if interfaces flap.

On a shared LAN with many routers, full adjacencies between every pair would mean n(n−1)/2 relationships and a lot of repeated flooding. The DR solves that: everyone forms a full adjacency with the DR (and the BDR as a hot spare), sends updates to them on 224.0.0.6, and the DR floods to everyone on 224.0.0.5. The election is not pre-emptive, because a new router with a higher priority would otherwise reset all adjacencies every time it joined.

### Worked example: who becomes DR?
Four routers on one LAN, all booted at the same time.

| Router | Priority | Router ID |
|---|---|---|
| R1 | 1 | 1.1.1.1 |
| R2 | 1 | 2.2.2.2 |
| R3 | 100 | 3.3.3.3 |
| R4 | 0 | 4.4.4.4 |

1. R4 has priority 0, so it can never be DR or BDR.
2. Highest priority wins: **R3 is DR**.
3. Among the rest (both priority 1), the higher router ID wins: **R2 is BDR**.
4. R1 is a DROTHER. It is FULL with R3 and R2, and 2-WAY with R4.

Now R3 reloads. R2 (BDR) becomes DR at once, and a new BDR is elected: R1. When R3 comes back it does **not** take the DR role back, even with priority 100; it becomes a DROTHER until the next election. To force it, reset OSPF on the others with `clear ip ospf process`.

### Also on the exam
- Only router (type 1) and network (type 2) LSAs exist in a single area; the DR creates the type 2 LSA for its segment.
- DR/BDR elections happen on broadcast and NBMA networks only, not on point-to-point links.
- If one end of a link is point-to-point and the other broadcast, they may still reach FULL, but each describes the link differently in its LSA, so SPF can drop routes. Keep network types matched.
