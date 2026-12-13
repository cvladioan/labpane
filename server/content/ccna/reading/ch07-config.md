### The idea
Configuring single-area OSPF is three things: start the process, put interfaces into area 0, and stop hellos where there are no routers.

### Enable OSPF – two ways
**Network statements** (match interfaces by IP and wildcard):
```
router ospf 1
 router-id 1.1.1.1
 network 10.0.12.0 0.0.0.3 area 0
 network 192.168.10.0 0.0.0.255 area 0
```
Any interface whose IP falls inside the network/wildcard is enabled. `network 10.0.0.0 0.255.255.255 area 0` matches every 10.x interface.

**Per interface** (clearer):
```
interface g0/1
 ip ospf 1 area 0
```

### Passive interfaces
On LAN interfaces with only hosts, stop sending hellos but still advertise the subnet:
```
router ospf 1
 passive-interface g0/2
```
Or `passive-interface default`, then `no passive-interface g0/0` on the router links.

### Default route into OSPF
On the edge router with a default route to the ISP: `default-information originate`.

### Verify
| Command | Shows |
|---|---|
| `show ip ospf neighbor` | Neighbours and state (want FULL) |
| `show ip ospf interface brief` | Which interfaces run OSPF, area, cost, state |
| `show ip route ospf` | OSPF-learned routes |
| `show ip protocols` | Router ID, networks, passive interfaces |

### On the routing triangle
Enable OSPF on all three routers' links and LANs, make the LAN interfaces passive, then PC1 can ping SRV1 without any static routes.

> Exam trap: the wildcard is the inverse of the mask (/30 → 0.0.0.3).

### Why it works this way
The `network` command does not advertise a network directly. It is a pattern: every interface whose IP address matches the address and wildcard is enabled for OSPF in that area. OSPF then sends hellos on that interface and advertises its connected subnet. That is why `network 10.0.0.0 0.255.255.255 area 0` can enable many interfaces at once, and why a wrong wildcard can silently miss an interface. The interface command `ip ospf 1 area 0` does the same thing per interface, with no pattern to get wrong.

Passive interfaces exist because LAN ports facing PCs should be advertised but should not send hellos: no router lives there, and hellos would let anyone on the LAN try to form an adjacency.

### Worked example: configure R1 on the triangle
R1: G0/0 192.168.10.1/24 (LAN), G0/1 10.0.12.1/30 (to R2), G0/2 10.0.13.1/30 (to R3).

```
R1(config)# router ospf 1
R1(config-router)# router-id 1.1.1.1
R1(config-router)# network 192.168.10.0 0.0.0.255 area 0
R1(config-router)# network 10.0.12.0 0.0.0.3 area 0
R1(config-router)# network 10.0.13.0 0.0.0.3 area 0
R1(config-router)# passive-interface g0/0
R1(config-router)# end
R1# show ip ospf interface brief
Interface    PID   Area   IP Address/Mask    Cost  State Nbrs F/C
Gi0/0        1     0      192.168.10.1/24    1     DR    0/0
Gi0/1        1     0      10.0.12.1/30       1     DR    1/1
Gi0/2        1     0      10.0.13.1/30       1     BDR   1/1
```

1. All three interfaces are in OSPF. Gi0/0 shows 0 neighbours, as it should be passive.
2. A `/30` wildcard is 0.0.0.3. Writing 0.0.0.255 would also work here but would match more than intended if another 10.0.12.x interface were added.
3. Set the router ID by hand so it does not change when interfaces change.

### Also on the exam
- Cost = reference bandwidth / interface bandwidth. Raise the reference on **every** router (`auto-cost reference-bandwidth 10000`, in Mb/s) so 1 G and 10 G links get different costs (10 and 1).
