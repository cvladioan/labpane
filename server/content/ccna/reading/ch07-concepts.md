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
