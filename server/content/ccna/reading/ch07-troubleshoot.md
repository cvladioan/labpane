### The idea
OSPF problems come in two kinds. Fix them in this order:
1. **Neighbours do not form.**
2. Neighbours are FULL but **a route is missing**.

### 1. No neighbour – check the hello rules
| Check | Command |
|---|---|
| Interface up, right IP and mask? | `show ip interface brief` |
| OSPF enabled on it, right area? | `show ip ospf interface brief` |
| Passive by mistake? | `show ip protocols` |
| Timers, network type match? | `show ip ospf interface g0/1` |
| An ACL blocking OSPF (IP protocol 89)? | `show access-lists` |
| Duplicate router ID? | log: `DUP_RTRID` |

Stuck states tell you a lot:
- **Init**: hellos only go one way (ACL, one-way link).
- **ExStart/Exchange**: **MTU mismatch**.
- Nothing at all: wrong subnet, area, timers, authentication, or passive.

### 2. FULL, but the route is missing
- The far router does **not advertise** that network (no network statement / interface not in OSPF).
- The route is there, but a **better route** (lower AD, e.g. a static) wins.
- A route filter, or the network is in another area and not reaching here.
Check `show ip ospf database` (is the LSA there?) and `show ip route` on the far router.

### Logs
`%OSPF-5-ADJCHG: Process 1, Nbr 2.2.2.2 on Gi0/1 from LOADING to FULL, Loading Done` – adjacency came up.

> Exam trap: if one router is passive on a link, there is no neighbour on that link, even though the subnet is still advertised.
