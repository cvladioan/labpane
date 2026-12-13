### The idea
**OSPF** is a link-state routing protocol. Every router learns the full map of its area, then each one calculates its own best paths. Static routes do not adapt; OSPF does.

### How it works, in 4 steps
1. **Neighbours**: routers send **hellos** (to 224.0.0.5) on OSPF interfaces and become neighbours.
2. **LSAs**: each router describes its links in **Link-State Advertisements** and floods them to its neighbours.
3. **LSDB**: every router in an area ends up with the **same link-state database** (the same map).
4. **SPF**: each router runs **Dijkstra's SPF** on the map, with itself as the root, and puts the best routes in its routing table (code `O`, AD **110**).

### Cost (the metric)
Cost = **reference bandwidth / interface bandwidth**. Default reference = 100 Mbps.

| Link | Cost |
|---|---|
| 10 Mbps | 10 |
| 100 Mbps | 1 |
| 1 Gbps | 1 (!) |
| 10 Gbps | 1 (!) |

With the default, everything 100 Mbps and faster costs 1. Fix it on **every** router: `auto-cost reference-bandwidth 100000` (in Mbps). Or set one link: `ip ospf cost 50`.

Route cost = sum of the **outgoing** interface costs along the path.

### What must match for neighbours
- Same **area**
- Same **subnet and mask** on the link
- Same **hello / dead timers** (10 / 40 s on Ethernet)
- Same **authentication**
- Same **MTU** (or they stick in EXSTART/EXCHANGE)
- Unique **router IDs**
- Neither side **passive** on that link

Process IDs do **not** need to match.

> Exam trap: OSPF is not "hop count". A 2-hop path of cost 2 beats a 1-hop path of cost 10.

### Why it works this way
Distance-vector protocols pass on their routing table: each router only knows what its neighbour told it, so bad information can spread and loops can form while the network settles. OSPF instead floods descriptions of links. Every router in an area builds the same database, the same map, and runs the same algorithm on it. Because everyone starts from the same facts, everyone reaches consistent, loop-free results, and a change is flooded at once instead of being passed along on timers.

Areas exist because flooding and SPF get expensive as a network grows. Inside an area every router has the full map; between areas, ABRs pass only summaries. Area 0 is the backbone that every other area connects to, which keeps inter-area routing loop free.

### Worked example: OSPF picks the path with more hops
Three routers, default reference bandwidth (100 Mbps). R1–R3 is a 10 Mbps link (cost 10). R1–R2 and R2–R3 are 1 Gbps links (cost 1 each). R3's LAN 192.168.30.0/24 is on a 1 Gbps interface (cost 1).

| Path from R1 | Outgoing interface costs | Total |
|---|---|---|
| R1 → R3 directly | 10 (R1's 10 Mb link) + 1 (R3's LAN) | 11 |
| R1 → R2 → R3 | 1 + 1 + 1 | **3** |

R1 installs `O 192.168.30.0/24 [110/3] via 10.0.12.2`. A hop-count protocol like RIP would have chosen the slow direct link (1 hop versus 2).

Remember the trap: with the default reference of 100 Mbps, a 1 Gbps and a 10 Gbps link both cost 1. If R1–R2 were 10 Gbps and R1–R3 1 Gbps, OSPF could not tell them apart. Fix it on every router with `auto-cost reference-bandwidth 100000`.

### Also on the exam
- **Packet types**: 1 Hello (find and keep neighbours), 2 **DBD** (database summary), 3 **LSR** (request), 4 **LSU** (update, carries LSAs), 5 LSAck. OSPF is **IP protocol 89** (not TCP/UDP).
- **Neighbour states**: Down → Init → 2-Way → ExStart → Exchange → Loading → Full. Stuck in ExStart/Exchange = MTU mismatch. On a broadcast LAN, **DROTHERs** stay 2-Way with each other and go Full only with the DR and BDR. Hellos go to **224.0.0.5** (all OSPF routers); updates to the DR/BDR use **224.0.0.6**.
- Timers: hello/dead **10/40** s on broadcast and point-to-point, **30/120** on NBMA. Changing hello alone makes IOS set dead = 4 × hello.
- **LSA types**: 1 router (every router, its own links), 2 network (the DR, for a multi-access segment), 3 summary (from an ABR), 5 external (from an ASBR).
- **Areas**: an **ABR** has interfaces in area 0 and another area; an **ASBR** injects external routes. Areas keep LSDBs small and limit SPF runs.
- Failure detection waits for the dead timer when a switch sits between routers; **BFD** or lower timers detect it faster.
- **Distance vector vs link state**: distance-vector protocols (RIP) pass their routing table to neighbours and know only "distance and direction"; link-state protocols (OSPF) flood link descriptions so each router holds the whole map and computes paths itself, which converges faster and avoids loops.
- Every non-backbone area must touch **area 0**; inter-area routes always pass through the backbone.
- ExStart picks a master and slave (higher router ID is master) for the DBD exchange. Flooding is made reliable by **LSAck** packets, not TCP. LSAs are refreshed every 30 minutes even without changes.
- On broadcast links the hello also carries the subnet mask, so a /24 and a /25 on the same link never become neighbours.
- Equal-cost paths are all installed (ECMP). AD is compared only between different sources (static 1 beats OSPF 110); longest prefix is checked before either.
- Cost examples with the default reference (100 Mb/s): 10 Mb/s = 10, T1 1.544 Mb/s = 64, anything ≥ 100 Mb/s = 1.
