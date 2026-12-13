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

### Why it works this way
An OSPF adjacency is a chain of agreements. The hello carries the area, mask (on broadcast links), hello and dead timers, authentication and stub flags, and a router silently ignores a hello that disagrees on any of them. So most problems show up as "no neighbour at all" and the cause is found by comparing the two interfaces. Once neighbours see each other, they exchange database descriptions, which is where an MTU mismatch stalls them in EXSTART or EXCHANGE.

Even with FULL neighbours, a route can be missing because the interface holding that subnet is not in OSPF, it is in a different area than expected, or a better route from another source (lower AD) is in the table instead. So troubleshooting splits into two questions: are the neighbours FULL, and is the network advertised?

### Worked example: no neighbour between R1 and R2
`show ip ospf neighbor` on R1 shows nothing for G0/1. Compare the two sides:

```
R1# show ip ospf interface g0/1
  Internet Address 10.0.12.1/30, Area 0
  Timer intervals configured, Hello 10, Dead 40
R2# show ip ospf interface g0/0
  Internet Address 10.0.12.2/30, Area 0
  Timer intervals configured, Hello 5, Dead 20
```

1. Same area, same subnet. The timers differ: R2 has hello 5 / dead 20. Hellos with different timers are ignored.
2. R2's log or `debug ip ospf hello` would show "Mismatched hello parameters from 10.0.12.1".
3. Fix on R2: `no ip ospf hello-interval` under G0/0. If only the hello was changed, dead goes back to 40 with it; if dead was also set by hand, remove that too with `no ip ospf dead-interval`.
4. Neighbours go to FULL within seconds.

Checklist order that always works: interface up and in OSPF, same subnet and mask, same area, timers, authentication, passive interface, duplicate router ID, then MTU if stuck in EXSTART.

### Also on the exam
- Neighbour checklist: same subnet and mask, same **area**, same hello/dead timers, same authentication, unique **router IDs**, matching MTU, interface not passive, L1/L2 up.
- `%OSPF-4-ERRRCV` messages log mismatched hellos (e.g. wrong area or mask).
- Route missing but neighbours Full: check the `network` statements, the LSDB (`show ip ospf database`), a passive LAN interface or ACLs.
- `debug ip ospf adj` shows each adjacency step live (stop with `undebug all`). `show ip ospf interface g0/0` shows the hello/dead timers, network type, cost and whether the interface is passive.
