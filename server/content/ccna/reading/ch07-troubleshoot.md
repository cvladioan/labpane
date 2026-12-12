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

### Also on the exam
- Neighbour checklist: same subnet and mask, same **area**, same hello/dead timers, same authentication, unique **router IDs**, matching MTU, interface not passive, L1/L2 up.
- `%OSPF-4-ERRRCV` messages log mismatched hellos (e.g. wrong area or mask).
- Route missing but neighbours Full: check the `network` statements, the LSDB (`show ip ospf database`), a passive LAN interface or ACLs.
- `debug ip ospf adj` shows each adjacency step live (stop with `undebug all`). `show ip ospf interface g0/0` shows the hello/dead timers, network type, cost and whether the interface is passive.
